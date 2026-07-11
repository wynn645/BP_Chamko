import numpy as np
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from session import SESSIONS, safe_json, df_to_records

router = APIRouter()


@router.get("/job/{job_id}/steps")
def get_job_steps(job_id: str, session_id: str):
    if session_id not in SESSIONS:
        raise HTTPException(status_code=404, detail="Session nenájdená")

    steps = SESSIONS[session_id]["steps"]
    job_steps = steps[steps["Main_JobID"] == job_id].copy()
    job_steps = job_steps.replace([np.inf, -np.inf], np.nan)

    return JSONResponse(content=safe_json(df_to_records(job_steps)))


@router.delete("/session/{session_id}")
def delete_session(session_id: str):
    SESSIONS.pop(session_id, None)
    return {"ok": True}