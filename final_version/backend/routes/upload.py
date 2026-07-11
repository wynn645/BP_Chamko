import uuid
import pandas as pd
from fastapi import APIRouter, File, HTTPException, UploadFile

from processing import process_csv
from session import SESSIONS

router = APIRouter()


@router.post("/upload")
async def upload(file: UploadFile = File(...)):
    raw = await file.read()

    try:
        jobs_df, steps_df = process_csv(raw)
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Chyba pri spracovaní: {e}")

    session_id = str(uuid.uuid4())
    SESSIONS[session_id] = {"jobs": jobs_df, "steps": steps_df}

    start_min = jobs_df["Start_dt"].min()
    start_max = jobs_df["Start_dt"].max()

    return {
        "session_id": session_id,
        "total_jobs": len(jobs_df),
        "date_min": start_min.date().isoformat() if pd.notna(start_min) else None,
        "date_max": start_max.date().isoformat() if pd.notna(start_max) else None,
        "users": sorted(jobs_df["User"].dropna().unique().tolist()),
        "partitions": sorted(jobs_df["Partition"].dropna().unique().tolist()),
    }