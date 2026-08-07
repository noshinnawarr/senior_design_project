import pandas as pd
import joblib

from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score

# -------------------------------
# 1. LOAD DATA (USE SMALL PART FIRST)
# -------------------------------

df = pd.read_csv("interaction.csv", nrows=100000)  # change later

# -------------------------------
# 2. CLEAN
# -------------------------------

df = df.dropna()

# -------------------------------
# 3. FEATURE ENGINEERING
# -------------------------------

df["watch_ratio"] = df["watch_time"] / df["duration"]
df["watch_ratio"] = df["watch_ratio"].clip(0, 1)

# Convert bool → int
bool_cols = [
    "cvm_like",
    "comment",
    "follow",
    "collect",
    "forward",
    "hate"
]

for col in bool_cols:
    df[col] = df[col].astype(int)

# -------------------------------
# 4. CREATE LABELS
# -------------------------------

def label_row(row):
    if row["watch_ratio"] >= 0.75 and row["cvm_like"] == 1:
        return "Attentive"
    elif row["watch_ratio"] < 0.25:
        return "Impulsive"
    else:
        return "Distracted"

df["label"] = df.apply(label_row, axis=1)

# -------------------------------
# 5. FEATURES
# -------------------------------

features = [
    "watch_ratio",
    "cvm_like",
    "comment",
    "follow",
    "collect",
    "forward",
    "hate"
]

X = df[features]
y = df["label"]

# -------------------------------
# 6. SPLIT (70 / 15 / 15)
# -------------------------------

# First split: 70 train / 30 temp
X_train, X_temp, y_train, y_temp = train_test_split(
    X, y, test_size=0.3, random_state=42
)

# Second split: 15 val / 15 test
X_val, X_test, y_val, y_test = train_test_split(
    X_temp, y_temp, test_size=0.5, random_state=42
)

print("Train:", len(X_train))
print("Val:", len(X_val))
print("Test:", len(X_test))

# -------------------------------
# 7. TRAIN BASE MODEL
# -------------------------------

model = RandomForestClassifier(
    n_estimators=100,
    max_depth=None,
    random_state=42
)

model.fit(X_train, y_train)

# -------------------------------
# 8. VALIDATION (TUNING)
# -------------------------------

val_pred = model.predict(X_val)
val_acc = accuracy_score(y_val, val_pred)

print("Validation Accuracy:", round(val_acc * 100, 2), "%")

# 👉 OPTIONAL: Try better params if needed
# Example:
# model = RandomForestClassifier(n_estimators=200, max_depth=10)

# -------------------------------
# 9. FINAL TEST (DO NOT TOUCH AFTER THIS)
# -------------------------------

test_pred = model.predict(X_test)
test_acc = accuracy_score(y_test, test_pred)

print("Final Test Accuracy:", round(test_acc * 100, 2), "%")

# -------------------------------
# 10. SAVE MODEL
# -------------------------------

joblib.dump(model, "model.pkl")
print("Model saved as model.pkl")