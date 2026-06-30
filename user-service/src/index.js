import express from 'express';
import dotenv from 'dotenv';
import { query } from './db.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { connectRedis, redis } from './redis.js';
import crypto from 'node:crypto';
import { validateAccessToken } from './authClient.js';
dotenv.config();

// Express application for the external HTTP API.
const app = express();

// Runtime settings come from Docker Compose environment variables.
const port = process.env.PORT || 3000;
const jwtSecret = process.env.JWT_SECRET || 'dev-secret';
const accessTokenTtl = process.env.ACCESS_TOKEN_TTL || '5m';
const refreshTokenTtl = process.env.REFRESH_TOKEN_TTL || '24h';
const refreshTokenTtlSeconds = Number(process.env.REFRESH_TOKEN_TTL_SECONDS || 86400);

// JSON parser is needed for POST/PATCH request bodies.
app.use(express.json());

// Static files are the small browser UI: index.html, style.css, app.js.
app.use(express.static('public'));

// Health endpoint checks that PostgreSQL and Redis are reachable.
app.get('/health', async (req, res) => {
    await query('SELECT 1');
    await redis.ping();

    res.json({
        status: 'ok',
        service: 'user-service',
        database: 'connected',
        cache: 'connected'
    });
});

// Registration creates a user and stores only the password hash.
app.post('/api/register', async (req, res) => {
    const { email, name, password } = req.body;

    if (!email || !name || !password) {
        return res.status(400).json({
            error: 'email, name and password are required'
        });
    }

    if (password.length < 8) {
        return res.status(400).json({
            error: 'password must be at least 8 characters'
        });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    try {
        // Parameters $1, $2, $3 protect the query from SQL injection.
        const result = await query(
            `INSERT INTO users (email, name, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, email, name, role, created_at`,
            [email, name, passwordHash]
        );

        res.status(201).json({
            user: result.rows[0]
        });
    } catch (error) {
        // PostgreSQL error 23505 means unique constraint violation.
        if (error.code === '23505') {
            return res.status(409).json({
                error: 'user with this email already exists'
            });
        }

        res.status(500).json({
            error: 'internal server error'
        });
    }
});

// Login checks password and returns access/refresh JWT tokens.
app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            error: 'email and password are required'
        });
    }

    try {
        const result = await query(
            `SELECT id, email, name, role, password_hash, created_at
       FROM users
       WHERE email = $1`,
            [email]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(401).json({
                error: 'invalid email or password'
            });
        }

        const passwordIsValid = await bcrypt.compare(password, user.password_hash);

        if (!passwordIsValid) {
            return res.status(401).json({
                error: 'invalid email or password'
            });
        }

        // Access token is short-lived and used for protected API requests.
        const accessToken = jwt.sign(
            {
                sub: user.id,
                role: user.role,
                type: 'access'
            },
            jwtSecret,
            {
                expiresIn: accessTokenTtl
            }
        );
        const sessionId = crypto.randomUUID();

        // Refresh token contains a sessionId that must exist in Redis.
        const refreshToken = jwt.sign(
            {
                sub: user.id,
                role: user.role,
                sessionId,
                type: 'refresh'
            },
            jwtSecret,
            {
                expiresIn: refreshTokenTtl
            }
        );

        // Store refresh session in Redis with the same lifetime as refresh token.
        await redis.set(
            `session:${sessionId}`,
            JSON.stringify({
                userId: user.id,
                role: user.role
            }),
            {
                EX: refreshTokenTtlSeconds
            }
        );
        res.json({
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                role: user.role,
                created_at: user.created_at
            },
            accessToken,
            refreshToken
        });
    } catch (error) {
        res.status(500).json({
            error: 'internal server error'
        });
    }
});

// Protected route: returns the current user by id from the access token.
app.get('/api/me', requireAuth, async (req, res) => {
    try {
        const result = await query(
            `SELECT id, email, name, role, created_at
       FROM users
       WHERE id = $1`,
            [req.user.id]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(404).json({
                error: 'user not found'
            });
        }

        res.json({
            user
        });
    } catch (error) {
        res.status(500).json({
            error: 'internal server error'
        });
    }
});

// User can change only their own password and must provide a refresh token.
app.patch('/api/me/password', requireAuth, async (req, res) => {
    const refreshToken = req.headers['x-refresh-token'];
    const { oldPassword, newPassword } = req.body;

    if (!refreshToken) {
        return res.status(401).json({
            error: 'x-refresh-token header is required'
        });
    }

    if (!oldPassword || !newPassword) {
        return res.status(400).json({
            error: 'oldPassword and newPassword are required'
        });
    }

    if (newPassword.length < 8) {
        return res.status(400).json({
            error: 'new password must be at least 8 characters'
        });
    }

    try {
        // Refresh token is checked locally and then matched with Redis session.
        const payload = jwt.verify(refreshToken, jwtSecret);

        if (payload.type !== 'refresh') {
            return res.status(401).json({
                error: 'refresh token is invalid'
            });
        }

        if (payload.sub !== req.user.id) {
            return res.status(403).json({
                error: 'refresh token belongs to another user'
            });
        }

        const sessionJson = await redis.get(`session:${payload.sessionId}`);

        if (!sessionJson) {
            return res.status(401).json({
                error: 'refresh session not found'
            });
        }

        const session = JSON.parse(sessionJson);

        if (session.userId !== req.user.id) {
            return res.status(403).json({
                error: 'session belongs to another user'
            });
        }

        const result = await query(
            `SELECT id, password_hash
       FROM users
       WHERE id = $1`,
            [req.user.id]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(404).json({
                error: 'user not found'
            });
        }

        const oldPasswordIsValid = await bcrypt.compare(
            oldPassword,
            user.password_hash
        );

        if (!oldPasswordIsValid) {
            return res.status(401).json({
                error: 'old password is invalid'
            });
        }

        const newPasswordHash = await bcrypt.hash(newPassword, 10);

        await query(
            `UPDATE users
       SET password_hash = $1,
           updated_at = now()
       WHERE id = $2`,
            [newPasswordHash, req.user.id]
        );

        // Remove session so the same refresh token cannot be reused.
        await redis.del(`session:${payload.sessionId}`);

        res.json({
            status: 'password_changed'
        });
    } catch (error) {
        res.status(401).json({
            error: 'refresh token is invalid or expired'
        });
    }
});

// Admin-only route: update another user's name or role.
app.patch('/api/users/:id', requireAuth, requireAdmin, async (req, res) => {
    const { name, role } = req.body;

    if (!name && !role) {
        return res.status(400).json({
            error: 'name or role is required'
        });
    }

    if (role && role !== 'user' && role !== 'admin') {
        return res.status(400).json({
            error: 'role must be user or admin'
        });
    }

    try {
        const result = await query(
            `UPDATE users
       SET name = COALESCE($1, name),
           role = COALESCE($2, role),
           updated_at = now()
       WHERE id = $3
       RETURNING id, email, name, role, created_at, updated_at`,
            [name || null, role || null, req.params.id]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(404).json({
                error: 'user not found'
            });
        }

        res.json({
            user
        });
    } catch (error) {
        res.status(500).json({
            error: 'internal server error'
        });
    }
});

// Admin-only route: delete user by id.
app.delete('/api/users/:id', requireAuth, requireAdmin, async (req, res) => {
    try {
        const result = await query(
            `DELETE FROM users
       WHERE id = $1
       RETURNING id`,
            [req.params.id]
        );

        if (!result.rows[0]) {
            return res.status(404).json({
                error: 'user not found'
            });
        }

        res.status(204).send();
    } catch (error) {
        res.status(500).json({
            error: 'internal server error'
        });
    }
});

// Middleware asks the Go auth-service to validate the access token through gRPC.
async function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).json({
            error: 'authorization header is required'
        });
    }

    const [type, token] = authHeader.split(' ');

    if (type !== 'Bearer' || !token) {
        return res.status(401).json({
            error: 'bearer token is required'
        });
    }

    try {
        const result = await validateAccessToken(token);

        if (!result.valid) {
            return res.status(401).json({
                error: result.error || 'invalid access token'
            });
        }

        req.user = {
            id: result.user_id,
            role: result.role
        };

        next();
    } catch (error) {
        return res.status(401).json({
            error: 'invalid or expired access token'
        });
    }
}

// Middleware for operations allowed only to administrators.
function requireAdmin(req, res, next) {
    if (req.user.role !== 'admin') {
        return res.status(403).json({
            error: 'admin role is required'
        });
    }

    next();
}

// Connect to Redis before accepting HTTP requests.
await connectRedis();

app.listen(port, () => {
    console.log(`user-service is running on port ${port}`);
});
