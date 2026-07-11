import io
import re
import numpy as np
import pandas as pd


def parse_memory_from_tres(tres_str) -> float:
    # Vytiahne hodnotu pamäte z TRES reťazca (napr. "mem=2000G,cpu=64")
    if pd.isna(tres_str) or not isinstance(tres_str, str):
        return np.nan

    match = re.search(r"mem=(\d+(?:\.\d+)?)([KMGT]?)", tres_str)
    if not match:
        return np.nan

    value = float(match.group(1))
    unit = match.group(2)

    if unit == "K":
        return value / (1024 ** 2)
    elif unit == "M":
        return value / 1024
    elif unit == "G":
        return value
    elif unit == "T":
        return value * 1024
    else:
        return value / (1024 ** 3)


def parse_nodes_from_tres(tres_str) -> int:
    if pd.isna(tres_str) or not isinstance(tres_str, str):
        return 1

    match = re.search(r"node=(\d+)", tres_str)
    return int(match.group(1)) if match else 1


def parse_cpus_from_tres(tres_str):
    if pd.isna(tres_str) or not isinstance(tres_str, str):
        return np.nan

    match = re.search(r"cpu=(\d+)", tres_str)
    return int(match.group(1)) if match else np.nan


def parse_reqmem(val) -> float:
    # Parsuje stĺpec ReqMem zo sacct (napr. "2000G", "252000M")
    if pd.isna(val) or not isinstance(val, str):
        return np.nan

    match = re.match(r"(\d+(?:\.\d+)?)([KMGT]?)", val.strip())
    if not match:
        return np.nan

    value = float(match.group(1))
    unit = match.group(2)

    if unit == "K":
        return value / (1024 ** 2)
    elif unit == "M":
        return value / 1024
    elif unit == "G":
        return value
    elif unit == "T":
        return value * 1024

    return value


def convert_time_to_hours(time_str) -> float:
    # Konvertuje časové formáty zo sacct na hodiny
    # Podporuje: dd-hh:mm:ss, hh:mm:ss, mm:ss.ms
    if pd.isna(time_str) or not isinstance(time_str, str):
        return 0.0

    match = re.match(r"(?:(\d+)-)?(\d+):(\d+):(\d+)", time_str)
    if match:
        days = int(match.group(1)) if match.group(1) else 0
        hours = int(match.group(2))
        minutes = int(match.group(3))
        seconds = int(match.group(4))
        return days * 24 + hours + minutes / 60 + seconds / 3600

    match2 = re.match(r"^(\d+):(\d+)(?:\.(\d+))?$", time_str)
    if match2:
        minutes = int(match2.group(1))
        seconds = int(match2.group(2))
        millis = int(match2.group(3)) if match2.group(3) else 0
        return (minutes * 60 + seconds + millis / 1000) / 3600

    return 0.0


def process_csv(raw_bytes: bytes) -> tuple[pd.DataFrame, pd.DataFrame]:
    df = pd.read_csv(
        io.StringIO(raw_bytes.decode("utf-8")),
        sep="|",
        dtype={"JobID": str},
        low_memory=False,
        na_values=["na", "NaN", "NAN", ""],
    )
    df.columns = df.columns.str.strip()

    # Oddelíme hlavné joby od krokov (steps obsahujú bodku v JobID)
    main_jobs = df[~df["JobID"].str.contains(r"\.", na=False)].copy()
    all_steps = df[df["JobID"].str.contains(r"\.", na=False)].copy()
    all_steps["Main_JobID"] = all_steps["JobID"].str.split(".").str[0]
    all_steps["Step_Type"] = all_steps["JobID"].str.split(".").str[1]

    # Pre výpočet MaxMem prechádzame všetkými krokmi a hľadáme najväčšiu hodnotu
    # MaxRSS z TRESUsageInMax * počet uzlov kroku = skutočná spotreba pamäte kroku
    all_steps["MaxRSS_Max_GB"] = all_steps["TRESUsageInMax"].apply(parse_memory_from_tres)
    all_steps["Step_Nodes"] = all_steps["AllocTRES"].apply(parse_nodes_from_tres)
    all_steps["Step_MaxMem_GB"] = all_steps["MaxRSS_Max_GB"] * all_steps["Step_Nodes"]

    # Pre každý job vyberieme krok s najvyššou hodnotou MaxMem
    idx_max = all_steps.groupby("Main_JobID")["Step_MaxMem_GB"].idxmax().dropna()
    max_mem_per_job = all_steps.loc[idx_max, ["Main_JobID", "Step_MaxMem_GB"]].copy()
    max_mem_per_job = max_mem_per_job.rename(columns={"Step_MaxMem_GB": "MaxMem_GB"})

    # CPU metriky pre hlavné joby
    for col in ["TotalCPU", "CPUTime", "Elapsed"]:
        main_jobs[f"{col}_Hours"] = main_jobs[col].astype(str).apply(convert_time_to_hours)

    main_jobs["CPU_Efficiency"] = (
        main_jobs["TotalCPU_Hours"] / main_jobs["CPUTime_Hours"] * 100
    ).replace([np.inf, -np.inf], np.nan).clip(upper=100)

    main_jobs["Unused_Core_Hours"] = (
        main_jobs["CPUTime_Hours"] - main_jobs["TotalCPU_Hours"]
    ).clip(lower=0)

    # Merge MaxMem - najväčšia hodnota naprieč všetkými krokmi
    merged = main_jobs.merge(
        max_mem_per_job,
        left_on="JobID",
        right_on="Main_JobID",
        how="left"
    )

    # ReqMem je samostatný stĺpec v sacct výstupe
    if "ReqMem" in merged.columns:
        merged["RequestedMem_GB"] = merged["ReqMem"].apply(parse_reqmem)
    else:
        merged["RequestedMem_GB"] = merged["AllocTRES"].apply(parse_memory_from_tres)

    merged["Memory_Efficiency"] = (
        merged["MaxMem_GB"] / merged["RequestedMem_GB"] * 100
    ).replace([np.inf, -np.inf], np.nan).fillna(0)

    merged["AllocMem_GB"] = merged["AllocTRES"].apply(parse_memory_from_tres)
    merged["Start_dt"] = pd.to_datetime(merged["Start"], errors="coerce")
    merged["End_dt"] = pd.to_datetime(merged["End"], errors="coerce")

    keep = [
        "JobID", "JobName", "User", "Partition",
        "Start", "End", "Start_dt", "End_dt",
        "Elapsed_Hours", "CPUTime_Hours", "TotalCPU_Hours",
        "CPU_Efficiency", "Unused_Core_Hours",
        "AllocMem_GB", "MaxMem_GB", "RequestedMem_GB", "Memory_Efficiency",
        "AllocCPUS", "AllocNodes",
    ]
    keep = [c for c in keep if c in merged.columns]
    jobs_df = merged[keep].reset_index(drop=True)

    # Pripravíme steps DataFrame s užitočnými metrikami
    all_steps["TotalCPU_Hours"] = all_steps["TotalCPU"].astype(str).apply(convert_time_to_hours)
    all_steps["CPUTime_Hours"] = all_steps["CPUTime"].astype(str).apply(convert_time_to_hours)
    all_steps["Elapsed_Hours"] = all_steps["Elapsed"].astype(str).apply(convert_time_to_hours)
    all_steps["MaxRSS_GB"] = all_steps["TRESUsageInMax"].apply(parse_memory_from_tres)
    all_steps["AllocMem_GB"] = all_steps["AllocTRES"].apply(parse_memory_from_tres)
    all_steps["AllocCPUs_Step"] = all_steps["AllocTRES"].apply(parse_cpus_from_tres)
    all_steps["CPU_Efficiency"] = (
        all_steps["TotalCPU_Hours"] / all_steps["CPUTime_Hours"] * 100
    ).replace([np.inf, -np.inf], np.nan).clip(upper=100)

    steps_keep = [
        "JobID", "Main_JobID", "Step_Type",
        "Start", "End", "Elapsed_Hours",
        "TotalCPU_Hours", "CPUTime_Hours", "CPU_Efficiency",
        "MaxRSS_GB", "AllocMem_GB", "AllocCPUs_Step",
    ]
    steps_keep = [c for c in steps_keep if c in all_steps.columns]
    steps_df = all_steps[steps_keep].reset_index(drop=True)

    return jobs_df, steps_df