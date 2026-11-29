from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

from app.models import AnomalyEvent, AnomalyResponse, DataSource


def detect_market_anomalies(
    df: pd.DataFrame,
    pair: str,
    timeframe: str,
    data_source: DataSource,
    contamination: float = 0.04,
) -> AnomalyResponse:
    """Detect volume and volatility anomalies using Scikit-learn IsolationForest and rolling Z-scores."""
    if len(df) < 25:
        return AnomalyResponse(pair=pair, timeframe=timeframe, data_source=data_source, anomalies=[])

    work = df.copy().reset_index(drop=True)
    work["ret"] = work["close"].pct_change().fillna(0.0)
    work["range_pct"] = (work["high"] - work["low"]) / work["close"].replace(0.0, np.nan)
    work["range_pct"] = work["range_pct"].fillna(0.0)

    vol_mean = work["volume"].rolling(20, min_periods=5).mean().bfill()
    vol_std = work["volume"].rolling(20, min_periods=5).std().replace(0.0, np.nan).bfill().fillna(1.0)
    work["z_vol"] = (work["volume"] - vol_mean) / vol_std

    features = work[["ret", "range_pct", "z_vol"]].replace([np.inf, -np.inf], 0.0).fillna(0.0)
    model = IsolationForest(
        n_estimators=100,
        contamination=min(max(contamination, 0.01), 0.15),
        random_state=42,
    )
    preds = model.fit_predict(features)
    scores = -model.decision_function(features)

    events: list[AnomalyEvent] = []
    for idx, pred in enumerate(preds):
        z_vol = float(work.loc[idx, "z_vol"])
        ret_pct = float(work.loc[idx, "ret"]) * 100.0
        score = float(scores[idx])
        if pred == -1 or abs(z_vol) >= 2.8:
            abs_z = abs(z_vol)
            if abs_z >= 3.5 or abs(ret_pct) >= 4.0:
                severity = "HIGH"
            elif abs_z >= 2.2 or abs(ret_pct) >= 2.0:
                severity = "MEDIUM"
            else:
                severity = "LOW"

            reasons = []
            if z_vol >= 2.0:
                reasons.append(f"Volume spike (z={z_vol:.2f})")
            if abs(ret_pct) >= 1.5:
                direction = "surge" if ret_pct > 0 else "drop"
                reasons.append(f"Sharp price {direction} ({ret_pct:+.2f}%)")
            if not reasons:
                reasons.append("Multivariate candle shape outlier")

            events.append(
                AnomalyEvent(
                    pair=pair,
                    timeframe=timeframe,
                    timestamp=int(work.loc[idx, "time"]),
                    close_price=round(float(work.loc[idx, "close"]), 4),
                    volume=round(float(work.loc[idx, "volume"]), 4),
                    return_pct=round(ret_pct, 3),
                    z_score_volume=round(z_vol, 3),
                    anomaly_score=round(score, 4),
                    severity=severity,
                    reason=" · ".join(reasons),
                )
            )

    # Return newest anomalies first, capped for clean UI display
    events.sort(key=lambda e: e.timestamp, reverse=True)
    return AnomalyResponse(
        pair=pair,
        timeframe=timeframe,
        data_source=data_source,
        anomalies=events[:25],
    )
