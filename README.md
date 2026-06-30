# User/Auth Services

Учебный проект из двух сервисов:

- `user-service` — сервис на JavaScript/Node.js.
- `auth-service` — сервис на Go.
- PostgreSQL хранит пользователей.
- Redis хранит refresh-сессии.
- gRPC используется для связи сервисов.
- Локальный запуск выполняется через Docker Compose.

## Структура проекта

```text
auth-service/          Go-сервис для проверки access token
user-service/          Node.js-сервис с HTTP API и HTML-страницей
db/init/               SQL-инициализация PostgreSQL
proto/auth/v1/         gRPC-контракт
docker-compose.yml     Запуск всех контейнеров
```

## Запуск

Из корня проекта:

```powershell
docker compose up --build
```

## Проверка

```text
http://localhost:3000
http://localhost:3000/health
http://localhost:8081/health
```

## Сервисы

### user-service

Адрес:

```text
http://localhost:3000
```

Отвечает за:

- регистрацию пользователей;
- вход;
- выдачу access и refresh JWT;
- профиль пользователя;
- смену пароля;
- admin-операции;
- подключение к PostgreSQL и Redis;
- вызов `auth-service` через gRPC.

### auth-service

HTTP health:

```text
http://localhost:8081/health
```

gRPC:

```text
localhost:50051
```

Отвечает за проверку access token.

## База данных

PostgreSQL запускается в Docker.

```text
database: user_service
user: app
password: app
port: 5432
```

Таблица `users` хранит:

- `id`
- `email`
- `name`
- `password_hash`
- `role`
- `created_at`
- `updated_at`

## Redis

Redis запускается в Docker и используется для хранения refresh-сессий.

```text
port: 6379
```

## API

### Регистрация

```http
POST /api/register
Content-Type: application/json
```

```json
{
  "email": "user@example.com",
  "name": "User",
  "password": "password123"
}
```

### Вход

```http
POST /api/login
Content-Type: application/json
```

```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

Ответ содержит:

```text
accessToken
refreshToken
```

### Профиль

```http
GET /api/me
Authorization: Bearer <accessToken>
```

### Смена своего пароля

```http
PATCH /api/me/password
Authorization: Bearer <accessToken>
x-refresh-token: <refreshToken>
Content-Type: application/json
```

```json
{
  "oldPassword": "password123",
  "newPassword": "password456"
}
```

### Изменить пользователя как admin

```http
PATCH /api/users/<userId>
Authorization: Bearer <adminAccessToken>
Content-Type: application/json
```

```json
{
  "name": "New name",
  "role": "admin"
}
```

### Удалить пользователя как admin

```http
DELETE /api/users/<userId>
Authorization: Bearer <adminAccessToken>
```

## Роли

Есть две роли:

- `user` — обычный пользователь.
- `admin` — администратор.

Обычный пользователь может:

- смотреть свой профиль;
- менять только свой пароль.

Администратор может:

- менять данные любого пользователя;
- удалять пользователей.

## gRPC

Контракт находится здесь:

```text
proto/auth/v1/auth.proto
```

Метод:

```text
ValidateAccessToken
```

`user-service` отправляет access token в `auth-service`, а Go-сервис возвращает результат проверки, `user_id` и `role`.

## Выполненные требования

- Есть сервис на Go: `auth-service`.
- Есть сервис на JavaScript/Node.js: `user-service`.
- Оба сервиса запускаются в Docker.
- Локальный запуск работает через `docker-compose.yml`.
- Используется PostgreSQL.
- Используется Redis для хранения сессий.
- Сервисы общаются через gRPC.
- Есть HTTP API для регистрации.
- Есть роли `user` и `admin`.
- Admin может изменять данные любого пользователя.
- Только admin может удалять пользователей.
- Regular user может менять только свой пароль.
- Смена пароля происходит через refresh token.
- Защищенные операции проверяются через access token.
- Access и refresh tokens являются JWT.
- Время жизни access token по умолчанию: 5 минут.
- Время жизни токенов задается через переменные окружения.
