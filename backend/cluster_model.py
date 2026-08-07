"""
cluster_model.py
Run this ONCE to train and save model.pkl + scaler.pkl
Usage: python cluster_model.py
"""

import pandas as pd
import numpy as np
from sklearn.preprocessing import StandardScaler
from sklearn.cluster import KMeans
from sklearn.neighbors import KNeighborsClassifier
import joblib

# ── Load dataset ───────────────────────────────────────────────────────────
CSV_PATH = "interaction.csv"   # ← change to your actual CSV filename
NROWS    = None                # None = full file

df = pd.read_csv(CSV_PATH, nrows=NROWS)

# ── Feature engineering ────────────────────────────────────────────────────
df["watch_ratio"] = (df["watch_time"] / df["duration"]).clip(0, 1)

for col in ["cvm_like", "click", "comment", "follow", "collect", "forward", "hate"]:
    df[col] = df[col].astype(int)

FEATURES = ["watch_ratio", "cvm_like", "click", "comment",
            "follow", "collect", "forward", "hate"]

X = df[FEATURES].fillna(0)

# ── Scale ──────────────────────────────────────────────────────────────────
scaler = StandardScaler()
X_scaled = scaler.fit_transform(X)

# ── KMeans clustering (k=3) ────────────────────────────────────────────────
kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
df["cluster"] = kmeans.fit_predict(X_scaled)

# ── Map clusters → attention labels using combined engagement score ────────
cluster_profiles = df.groupby("cluster")[FEATURES].mean()

cluster_profiles["engagement_score"] = (
    cluster_profiles["cvm_like"] +
    cluster_profiles["comment"] +
    cluster_profiles["follow"] +
    cluster_profiles["collect"] +
    cluster_profiles["forward"]
)

# Weight engagement more than raw watch time
cluster_profiles["combined"] = (
    cluster_profiles["watch_ratio"] * 0.4 +
    cluster_profiles["engagement_score"] * 0.6
)

sorted_clusters = cluster_profiles["combined"].sort_values(ascending=False).index.tolist()

cluster_map = {
    sorted_clusters[0]: "Attentive",   # high watch + high engagement
    sorted_clusters[1]: "Distracted",  # moderate watch + low engagement
    sorted_clusters[2]: "Impulsive",   # low watch + no engagement
}

df["label"] = df["cluster"].map(cluster_map)

print("Cluster → label mapping:", cluster_map)
print("Label distribution:\n", df["label"].value_counts())
print("\nCluster profiles:")
print(df.groupby("label")[FEATURES].mean().round(3))

# ── Train KNN on cluster labels ────────────────────────────────────────────
knn = KNeighborsClassifier(n_neighbors=5)
knn.fit(X_scaled, df["label"])

# ── Save artefacts ─────────────────────────────────────────────────────────
joblib.dump(scaler, "scaler.pkl")
joblib.dump(knn,    "model.pkl")
print("\nSaved: scaler.pkl  model.pkl")

# ── Smoke test ─────────────────────────────────────────────────────────────
tests = [
    dict(watch_ratio=0.95, cvm_like=1, click=1, comment=0, follow=0, collect=1, forward=0, hate=0),
    dict(watch_ratio=0.04, cvm_like=0, click=0, comment=0, follow=0, collect=0, forward=0, hate=0),
    dict(watch_ratio=0.55, cvm_like=0, click=1, comment=0, follow=0, collect=0, forward=0, hate=0),
]
for t in tests:
    vec = [[t[f] for f in FEATURES]]
    pred = knn.predict(scaler.transform(vec))[0]
    print(f"  watch={t['watch_ratio']} like={t['cvm_like']} click={t['click']} collect={t['collect']}  →  {pred}")
