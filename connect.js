/* =========================================================
   SATRANG - connect.js (Permanent Frontend Data Layer)
   No Backend / No API / 100% localStorage based
   ========================================================= */

(function (global) {
  'use strict';

  const KEYS = {
    USERS: 'satrang_users_v1',
    SESSION: 'satrang_session_v1',
    TRANSACTIONS: 'satrang_transactions_v1',
    BETS: 'satrang_bets_v1',
    SETTINGS: 'satrang_settings_v1'
  };

  /* ---------- Safe Storage Helpers ---------- */
  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      console.error('[Satrang] Storage read error:', e);
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error('[Satrang] Storage write error:', e);
      return false;
    }
  }

  /* ---------- Simple Client-side Password Hash ---------- */
  function hashPassword(password) {
    const salt = 'satrang_salt_2026';
    const str = salt + '::' + password;
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }

  /* ---------- DB Init ---------- */
  function initDB() {
    if (!localStorage.getItem(KEYS.USERS)) writeJSON(KEYS.USERS, []);
    if (!localStorage.getItem(KEYS.TRANSACTIONS)) writeJSON(KEYS.TRANSACTIONS, []);
    if (!localStorage.getItem(KEYS.BETS)) writeJSON(KEYS.BETS, []);
    if (!localStorage.getItem(KEYS.SETTINGS)) {
      writeJSON(KEYS.SETTINGS, {
        siteName: 'Satrang',
        currency: '₹',
        minBet: 10
      });
    }
  }
  initDB();

  /* ---------- Auth API ---------- */
  const Auth = {
    /**
     * Register a new user using phone + password
     */
    register: function ({ phone, password, inviteCode }) {
      return new Promise((resolve, reject) => {
        const cleanPhone = String(phone || '').replace(/\D/g, '');
        if (cleanPhone.length !== 10) {
          return reject(new Error('Please enter a valid 10-digit phone number'));
        }
        if (!password || password.length < 6) {
          return reject(new Error('Password must be at least 6 characters'));
        }

        const users = readJSON(KEYS.USERS, []);
        const exists = users.find(u => u.phone === cleanPhone);
        if (exists) {
          return reject(new Error('This phone number is already registered'));
        }

        const newUser = {
          id: 'usr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
          phone: cleanPhone,
          email: '',
          passwordHash: hashPassword(password),
          inviteCode: (inviteCode || '').trim(),
          balance: 0,
          createdAt: new Date().toISOString()
        };

        users.push(newUser);
        writeJSON(KEYS.USERS, users);

        // Auto-login after registration
        const session = {
          userId: newUser.id,
          remember: true,
          loginAt: new Date().toISOString()
        };
        writeJSON(KEYS.SESSION, session);

        resolve({ success: true, user: sanitizeUser(newUser) });
      });
    },

    /**
     * Login using phone or email + password
     */
    login: function ({ method, identifier, password, remember }) {
      return new Promise((resolve, reject) => {
        const users = readJSON(KEYS.USERS, []);
        const cleanId = String(identifier || '').trim();
        if (!cleanId || !password) {
          return reject(new Error('Please fill all required fields'));
        }

        let user = null;
        if (method === 'email') {
          user = users.find(
            u => u.email && u.email.toLowerCase() === cleanId.toLowerCase()
          );
        } else {
          const cleanPhone = cleanId.replace(/\D/g, '');
          user = users.find(u => u.phone === cleanPhone);
        }

        if (!user) {
          return reject(new Error('Account not found. Please register first.'));
        }

        if (user.passwordHash !== hashPassword(password)) {
          return reject(new Error('Incorrect password'));
        }

        const session = {
          userId: user.id,
          remember: !!remember,
          loginAt: new Date().toISOString()
        };
        writeJSON(KEYS.SESSION, session);

        resolve({ success: true, user: sanitizeUser(user) });
      });
    },

    logout: function () {
      localStorage.removeItem(KEYS.SESSION);
    },

    getSession: function () {
      return readJSON(KEYS.SESSION, null);
    },

    getCurrentUser: function () {
      const session = readJSON(KEYS.SESSION, null);
      if (!session || !session.userId) return null;
      const users = readJSON(KEYS.USERS, []);
      const user = users.find(u => u.id === session.userId);
      return user ? sanitizeUser(user) : null;
    },

    isLoggedIn: function () {
      return !!Auth.getCurrentUser();
    },

    requireAuth: function (redirectTo = 'registration.html') {
      if (!Auth.isLoggedIn()) {
        window.location.href = redirectTo;
        return false;
      }
      return true;
    }
  };

  function sanitizeUser(u) {
    return {
      id: u.id,
      phone: u.phone,
      email: u.email || '',
      inviteCode: u.inviteCode || '',
      balance: Number(u.balance || 0),
      createdAt: u.createdAt
    };
  }

  /* ---------- Wallet Helpers (for future pages) ---------- */
  const Wallet = {
    getBalance: function () {
      const user = Auth.getCurrentUser();
      return user ? Number(user.balance || 0) : 0;
    },

    updateBalance: function (newBalance) {
      const session = Auth.getSession();
      if (!session) return false;
      const users = readJSON(KEYS.USERS, []);
      const idx = users.findIndex(u => u.id === session.userId);
      if (idx === -1) return false;
      users[idx].balance = Number(newBalance);
      writeJSON(KEYS.USERS, users);
      return true;
    },

    addTransaction: function (tx) {
      const list = readJSON(KEYS.TRANSACTIONS, []);
      list.unshift({
        id: 'tx_' + Date.now(),
        createdAt: new Date().toISOString(),
        ...tx
      });
      writeJSON(KEYS.TRANSACTIONS, list);
    },

    getTransactions: function () {
      const user = Auth.getCurrentUser();
      if (!user) return [];
      return readJSON(KEYS.TRANSACTIONS, []).filter(t => t.userId === user.id);
    }
  };

  /* ---------- Toast Notification Helper ---------- */
  function showToast(message, type = 'info') {
    let container = document.getElementById('satrang-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'satrang-toast-container';
      container.style.cssText =
        'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:99999;display:flex;flex-direction:column;gap:8px;width:90%;max-width:380px;pointer-events:none;';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    const bg =
      type === 'error'
        ? 'linear-gradient(135deg,#ff4d6d,#c9184a)'
        : type === 'success'
        ? 'linear-gradient(135deg,#22c55e,#15803d)'
        : 'linear-gradient(135deg,#2563eb,#1d4ed8)';

    toast.style.cssText = `
      background:${bg};
      color:#fff;
      padding:12px 16px;
      border-radius:12px;
      font-size:13.5px;
      font-weight:600;
      box-shadow:0 8px 24px rgba(0,0,0,.35);
      text-align:center;
      animation:toastIn .25s ease;
      pointer-events:auto;
      font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
    `;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-10px)';
      toast.style.transition = 'all .25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 2800);
  }

  /* ---------- Currency Formatter ---------- */
  function formatCurrency(amount) {
    const num = Number(amount || 0);
    return '₹' + num.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  /* Export Global Namespace */
  global.Connect = {
    Auth,
    Wallet,
    showToast,
    formatCurrency,
    KEYS
  };
})(window);