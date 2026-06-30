import pg from 'pg';

const { Pool } = pg;

// Pool keeps database connections and reuses them between requests.
export const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

// Small helper so other files do not work with pool directly.
export function query(text, params) {
    return pool.query(text, params);
}
