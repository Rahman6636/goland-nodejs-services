const output = document.querySelector('#output');

const registerForm = document.querySelector('#registerForm');
const loginForm = document.querySelector('#loginForm');
const profileButton = document.querySelector('#profileButton');
const logoutButton = document.querySelector('#logoutButton');
const passwordForm = document.querySelector('#passwordForm');

// Registration form calls POST /api/register.
registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const data = getFormData(registerForm);
    const result = await request('/api/register', {
        method: 'POST',
        body: data
    });

    show(result);
});

// Login saves tokens in browser storage for later protected requests.
loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const data = getFormData(loginForm);
    const result = await request('/api/login', {
        method: 'POST',
        body: data
    });

    if (result.accessToken && result.refreshToken) {
        localStorage.setItem('accessToken', result.accessToken);
        localStorage.setItem('refreshToken', result.refreshToken);
    }

    show(result);
});

// Profile request needs access token in Authorization header.
profileButton.addEventListener('click', async () => {
    const result = await request('/api/me', {
        method: 'GET',
        auth: true
    });

    show(result);
});

// Password change needs both access token and refresh token.
passwordForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const data = getFormData(passwordForm);
    const result = await request('/api/me/password', {
        method: 'PATCH',
        auth: true,
        refresh: true,
        body: data
    });

    if (result.status === 'password_changed') {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
    }

    show(result);
});

// Logout clears tokens only in the browser.
logoutButton.addEventListener('click', () => {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');

    show({
        status: 'logged_out'
    });
});

// Convert form fields into a plain object for JSON request body.
function getFormData(form) {
    const formData = new FormData(form);
    return Object.fromEntries(formData);
}

// Shared fetch helper for all UI actions.
async function request(url, options = {}) {
    const headers = {
        'Content-Type': 'application/json'
    };

    if (options.auth) {
        headers.Authorization = `Bearer ${localStorage.getItem('accessToken') || ''}`;
    }

    if (options.refresh) {
        headers['x-refresh-token'] = localStorage.getItem('refreshToken') || '';
    }

    const response = await fetch(url, {
        method: options.method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined
    });

    if (response.status === 204) {
        return {
            status: 204
        };
    }

    return response.json();
}

// Show server response in the <pre> block.
function show(data) {
    output.textContent = JSON.stringify(data, null, 2);
}
