"""
db.py – SQLite schema + connection helper for the platform service.

Videos carry the Stage-2 columns (status, transcript, summary,
quiz_eligible) that the upload-time AI pipeline (media_pipeline.py)
fills in; the generated MCQ pool lives in quiz_questions.
"""

import sqlite3

import config


def get_db():
    conn = sqlite3.connect(config.DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    with get_db() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                username      TEXT UNIQUE NOT NULL COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at    TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS tokens (
                token      TEXT PRIMARY KEY,
                user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS videos (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                filename      TEXT NOT NULL,
                caption       TEXT NOT NULL DEFAULT '',
                created_at    TEXT NOT NULL DEFAULT (datetime('now')),
                view_count    INTEGER NOT NULL DEFAULT 0,
                -- Stage 2 (upload-time AI pipeline) fills these in:
                status        TEXT NOT NULL DEFAULT 'ready',
                transcript    TEXT,
                summary       TEXT,
                quiz_eligible INTEGER
            );

            -- Stage 2: the per-video MCQ pool generated at upload time.
            -- Stage 3 samples 2-3 of these per probe and shuffles options.
            CREATE TABLE IF NOT EXISTS quiz_questions (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                video_id      INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
                question      TEXT NOT NULL,
                options       TEXT NOT NULL,   -- JSON array of exactly 4 strings
                correct_index INTEGER NOT NULL -- 0-3, into options as stored
            );

            CREATE TABLE IF NOT EXISTS follows (
                follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at  TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (follower_id, followee_id)
            );

            CREATE TABLE IF NOT EXISTS likes (
                user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                video_id   INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (user_id, video_id)
            );

            -- Per-user scrolling-session history. The frozen classifier
            -- (:5000) still does the scoring; the frontend records the
            -- result here keyed to the account.
            CREATE TABLE IF NOT EXISTS sessions (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                date        TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                label       TEXT NOT NULL,
                confidence  INTEGER NOT NULL,
                watch_ratio REAL NOT NULL,
                payload     TEXT
            );
        """)
