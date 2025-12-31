const axios = require("axios");
require("dotenv").config()
const API_URL = "https://assessment.ksensetech.com/api"
const headers = {
    "x-api-key": process.env.API_KEY
}
const sleep = (ms) => {
    return new Promise(resolve => setTimeout(resolve, ms));
}

const lastPageCount = (limit, totalPages, totalResults) => {
    return totalResults - limit * (totalPages - 1);
}
const getApi = async () => {
    const limit = 20;
    const maxRetries = 50;
    let retries = 0; //limit amount of retries

    let results = []; //store results
    let requestsFinished = false;
    let page = 1;

    while (!requestsFinished) {
        try {
            const { data } = await axios.get(`${API_URL}/patients?page=${page}&limit=${limit}`, { headers })
            const totalPages = data.pagination.totalPages;
            const total = data.pagination.total
            const lastPageLength = lastPageCount(limit, data.pagination.totalPages, data.pagination.total) //Calculate how many results should be on last page

            /*
                Check if page is short
            */
            if ((page < totalPages && data.data.length != limit) || (page === totalPages && lastPageLength != data.data.length)) {
                await sleep(100);
                console.log("page is short", page, totalPages, data.data.length, limit, lastPageLength)
                continue;
            }
            /* 
                Store results
                */
            results = [...results, ...data.data]

            if (data.pagination.hasNext) {
                page++
            } else {
                requestsFinished = true;
                if (total != results.length) {
                    throw new Error("End results don't equal what we want")
                }
            }

            await sleep(100);
            // we were succesful go next and reset retries
            retries = 0;
        } catch (error) {
            retries++

            if (retries > maxRetries) {
                requestsFinished = true;
                return { error: true, message: "ran out of retries" }
            }
            if (error?.status === 429) {
                await sleep(1000 + retries * 100)
            } else {
                await sleep(100);
            }
        }
    }

    return results
}

const calculateBloodPressureRisk = (entry) => {
    /*
    Blood Pressure Risk
        Note: If systolic and diastolic readings fall into different risk categories, use the higher risk stage for scoring.

        Normal (Systolic <120 AND Diastolic <80): 1 points
        Elevated (Systolic 120‑129 AND Diastolic <80): 2 points
        Stage 1 (Systolic 130‑139 OR Diastolic 80‑89): 3 points
        Stage 2 (Systolic ≥140 OR Diastolic ≥90): 4 points
            Invalid/Missing Data (0 points):
                • Missing systolic or diastolic values (e.g., "150/" or "/90")
                • Non-numeric values (e.g., "INVALID", "N/A")
                • Null, undefined, or empty values
    */
    try {
        const bp = entry.blood_pressure.split("/");
        const systolic = parseFloat(bp[0]);
        const diastolic = parseFloat(bp[1]);
        if (!Number.isFinite(systolic) || !Number.isFinite(diastolic)) return { value: 0, error: true };

        if (systolic >= 140 || diastolic >= 90) {
            return { value: 3 }
        }

        if ((systolic >= 130 && systolic <= 139) || (diastolic >= 80 && diastolic <= 89)) {
            return { value: 2 }
        }
        if (systolic >= 120 && systolic <= 129 && diastolic < 80) {
            return { value: 1 }
        }
        if (systolic < 120 && diastolic < 80) {
            return { value: 0 }
        }

    } catch (error) {
        return { value: 0, error: true };
    }
    return { value: 0, error: true };
}
const calculateTempatureRisk = (entry) => {
    /*
    Temperature Risk
        Normal (≤99.5°F): 0 points
        Low Fever (99.6-100.9°F): 1 point
        High Fever (≥‮0.101‬°F): 2 points
            Invalid/Missing Data (0 points):
                • Non-numeric values (e.g., "TEMP_ERROR", "invalid")
                • Null, undefined, or empty values
*/
    try {
        const temp = parseFloat(entry.temperature)
        if (!Number.isFinite(temp)) return { value: 0, error: true }
        if (temp <= 99.5) return { value: 0 } //what about hypothermia ??
        if (temp >= 99.6 && temp <= 100.9) return { value: 1 }
        if (temp >= 101) return { value: 2 }
    } catch (error) {
        return { value: 0, error: true };
    }
    return { value: 0, error: true };
}
const calculateAgeRisk = (entry) => {
    /*
    Age Risk
        Under 40 (<40 years): 0 points
        40-65 (40-65 years, inclusive): 1 point
        Over 65 (>65 years): 2 points
            Invalid/Missing Data (0 points):
                • Null, undefined, or empty values
                • Non-numeric strings (e.g., "fifty-three", "unknown")
    */
    try {
        const age = parseFloat(entry.age)
        if (!Number.isFinite(age)) return { value: 0, error: true }
        if (age < 40) return { value: 0 }
        if (age >= 40 && age <= 65) return { value: 1 }
        if (age > 65) return { value: 2 }
    } catch (error) {
        return { value: 0, error: true };
    }
    return { value: 0, error: true };
}
(async () => {
    if (!process.env.API_KEY) {
        throw new Error("Missing API_KEY in environment (.env).");
    }
    const results = await getApi();

    const high_risk_patients = [];
    const fever_patients = [];
    const data_quality_issues = [];


    const calculateResults = results.map(el => {
        const bpRisk = calculateBloodPressureRisk(el);
        const tempRisk = calculateTempatureRisk(el);
        const ageRisk = calculateAgeRisk(el);
        const totalRisk = bpRisk.value + tempRisk.value + ageRisk.value;
        console.log(totalRisk)
        if (totalRisk >= 4) {
            high_risk_patients.push(el.patient_id)

        }
        if (tempRisk.value >= 1) {
            fever_patients.push(el.patient_id)

        }
        if (tempRisk.error || bpRisk.error || ageRisk.error) {
            data_quality_issues.push(el.patient_id)

        }
        return el.patient_id
    })
    const { data } = await axios.post(`${API_URL}/submit-assessment`, { high_risk_patients, fever_patients, data_quality_issues }, { headers })
    console.log("results:", data);
})();