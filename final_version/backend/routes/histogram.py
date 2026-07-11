import pandas as pd
from fastapi import APIRouter, HTTPException
from typing import Optional

from session import SESSIONS

router = APIRouter()


@router.get("/histogram")
def get_histogram(
    session_id: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    users: Optional[str] = None,
    partitions: Optional[str] = None,
    group_by: str = "date",
    bin_size: str = "W",
    metric: str = "count",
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

    if group_by == "date":
        if bin_size == "D":
            df["Bin"] = df["Start_dt"].dt.floor("D").dt.date.astype(str)
        elif bin_size == "W":
            df["Bin"] = df["Start_dt"].dt.to_period("W").apply(lambda r: str(r.start_time.date()))
        else:
            df["Bin"] = df["Start_dt"].dt.to_period("M").apply(lambda r: str(r.start_time.date()))
    elif group_by == "user":
        df["Bin"] = df["User"].fillna("neznámy")
    else:
        df["Bin"] = df["Partition"].fillna("neznáma")

    if metric == "count":
        grouped = df.groupby("Bin").size().reset_index(name="value")
    else:
        grouped = df.groupby("Bin")[metric].sum().reset_index(name="value")

    grouped = grouped.sort_values("value", ascending=False)
    return grouped.to_dict(orient="records")