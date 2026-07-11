import math
import pandas as pd
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from typing import Optional

from session import SESSIONS, safe_json, df_to_records

router = APIRouter()


@router.get("/jobs")
def get_jobs(
    session_id: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    users: Optional[str] = None,
    partitions: Optional[str] = None,
    min_cpu_eff: float = 0,
    max_cpu_eff: float = 100,
    min_mem_eff: float = 0,
    max_mem_eff: float = 100,
    min_elapsed: float = 0,
    max_elapsed: float = 1e9,
    min_unused: float = 0,
    max_unused: float = 1e9,
    min_cputime: float = 0,
    max_cputime: float = 1e9,
    min_allocmem: float = 0,
    max_allocmem: float = 1e9,
    min_maxmem: float = 0,
    max_maxmem: float = 1e9,
    limit: int = 100000,
):
    if session_id not in SESSIONS:
        raise HTTPException(status_code=404, detail="Session nenájdená")

    df = SESSIONS[session_id]["jobs"].copy()

    if start_date:
        df = df[df["Start_dt"] >= pd.to_datetime(start_date)]
    if end_date:
        df = df[df["Start_dt"] <= pd.to_datetime(end_date)]

    if users:
        user_list = [u.strip() for u in users.split(",") if u.strip()]
        if user_list:
            df = df[df["User"].isin(user_list)]

    if partitions:
        part_list = [p.strip() for p in partitions.split(",") if p.strip()]
        if part_list:
            df = df[df["Partition"].isin(part_list)]

    def safe_between(series, lo, hi):
        return series.fillna(0).between(lo, hi)

    df = df[
        safe_between(df["CPU_Efficiency"], min_cpu_eff, max_cpu_eff) &
        safe_between(df["Memory_Efficiency"], min_mem_eff, max_mem_eff) &
        safe_between(df["Elapsed_Hours"], min_elapsed, max_elapsed) &
        safe_between(df["Unused_Core_Hours"], min_unused, max_unused) &
        safe_between(df["CPUTime_Hours"], min_cputime, max_cputime) &
        safe_between(df.get("AllocMem_GB", pd.Series(0, index=df.index)), min_allocmem, max_allocmem) &
        safe_between(df.get("MaxMem_GB", pd.Series(0, index=df.index)), min_maxmem, max_maxmem)
    ]

    total = len(df)
    df = df.head(limit)

    def safe_round(val, n=2):
        return round(val, n) if math.isfinite(val) else 0.0

    summary = {
        "total_jobs": total,
        "shown_jobs": len(df),
        "sum_cputime_h": safe_round(df["CPUTime_Hours"].sum()),
        "sum_unused_h": safe_round(df["Unused_Core_Hours"].sum()),
        "sum_elapsed_h": safe_round(df["Elapsed_Hours"].sum()),
        "avg_cpu_eff": safe_round(df["CPU_Efficiency"].mean()),
        "avg_mem_eff": safe_round(df["Memory_Efficiency"].mean()),
    }

    return JSONResponse(content=safe_json({"summary": summary, "jobs": df_to_records(df)}))