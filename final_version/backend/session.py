import math
import numpy as np
import pandas as pd


# In-memory úložisko sessions: session_id -> {"jobs": df, "steps": df}
SESSIONS: dict[str, dict] = {}


def safe_json(obj):
    # Rekurzívne konvertuje dict/list s nan/inf hodnotami na JSON-bezpečné hodnoty
    if isinstance(obj, dict):
        return {k: safe_json(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [safe_json(v) for v in obj]
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    return obj


def df_to_records(df: pd.DataFrame) -> list:
    # Konvertuje DataFrame na zoznam dictov bezpečných pre JSON serializáciu
    df = df.copy()

    for col in df.select_dtypes(include=["datetime64[ns]", "datetimetz"]).columns:
        df[col] = df[col].astype(str)

    df = df.replace([np.inf, -np.inf], np.nan)
    df = df.astype(object).where(df.notna(), other=None)

    return df.to_dict(orient="records")