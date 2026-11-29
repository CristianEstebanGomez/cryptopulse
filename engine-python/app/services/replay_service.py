from __future__ import annotations

from pathlib import Path

import pandas as pd

from app.models import CandlePoint, ReplaySessionInfo, ReplayStepResponse
from app.services.indicators import dataframe_to_candle_dicts


def _session_id(pair: str, timeframe: str) -> str:
    return f"{pair.replace('/', '_')}_{timeframe}"


def list_replay_sessions(data_dir: Path) -> list[ReplaySessionInfo]:
    """List captured Parquet replay sessions available on disk."""
    sessions: list[ReplaySessionInfo] = []
    if not data_dir.exists():
        return sessions

    for path in sorted(data_dir.glob("*.parquet")):
        stem = path.stem
        parts = stem.rsplit("_", 1)
        if len(parts) != 2:
            continue
        pair_raw, timeframe = parts
        pair = pair_raw.replace("_", "/")
        df = pd.read_parquet(path)
        if df.empty:
            continue
        sessions.append(
            ReplaySessionInfo(
                session_id=stem,
                pair=pair,
                timeframe=timeframe,
                bars=len(df),
                start_time=int(df["time"].iloc[0]),
                end_time=int(df["time"].iloc[-1]),
            )
        )
    return sessions


def get_replay_step(data_dir: Path, session_id: str, index: int) -> ReplayStepResponse:
    """Return a single deterministic replay bar with precomputed indicators."""
    safe_id = Path(session_id).name
    path = data_dir / f"{safe_id}.parquet"
    if not path.exists():
        raise FileNotFoundError(f"Replay session '{safe_id}' not found")

    df = pd.read_parquet(path)
    total = len(df)
    if total == 0:
        raise ValueError(f"Replay session '{safe_id}' is empty")

    clamped_idx = max(0, min(index, total - 1))
    # Include warm-up window so indicators are accurate on step
    start = max(0, clamped_idx - 60)
    window_df = df.iloc[start : clamped_idx + 1]
    enriched = dataframe_to_candle_dicts(window_df)
    candle = CandlePoint(**enriched[-1])
    return ReplayStepResponse(
        session_id=safe_id,
        index=clamped_idx,
        total_bars=total,
        candle=candle,
        data_source="replay",
    )
