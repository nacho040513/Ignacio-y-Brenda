import { db, waitForAuthUser } from './firebase-client.js?v=20261201';
import { collection, doc, getDoc, getDocs, query, where } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';

const roleCache = new Map();
const USER_COLLECTIONS = ['usuarios', 'usuario'];

function normalizeRole(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'admin') return 'admin';
  if (raw === 'editor') return 'editor';
  return '';
}

function readRoleFromData(data) {
  if (!data || typeof data !== 'object') return '';
  return normalizeRole(data.rol ?? data.Rol ?? data.role ?? '');
}

function buildRoleState(role, email) {
  const isAdmin = role === 'admin';
  const isEditor = role === 'editor';
  return {
    role: isAdmin ? 'admin' : (isEditor ? 'editor' : 'viewer'),
    email,
    isAdmin,
    isEditor,
    canWrite: isAdmin || isEditor,
    canDelete: isAdmin,
    canPrepareAdvent: isAdmin
  };
}

async function findRolesInCollection(collectionName, user, rawEmail, lowerEmail) {
  const found = [];
  const directIds = [...new Set([user.uid, lowerEmail, rawEmail].filter(Boolean))];
  for (const id of directIds) {
    try {
      const snap = await getDoc(doc(db, collectionName, id));
      if (snap.exists()) {
        const role = readRoleFromData(snap.data());
        if (role) found.push(role);
      }
    } catch {
      // Continúa buscando por campo de correo.
    }
  }

  const emailsToQuery = [...new Set([rawEmail, lowerEmail].filter(Boolean))];
  const emailFields = ['correo', 'Correo', 'email'];
  for (const field of emailFields) {
    for (const email of emailsToQuery) {
      try {
        const snapshot = await getDocs(query(collection(db, collectionName), where(field, '==', email)));
        snapshot.docs.forEach((document) => {
          const role = readRoleFromData(document.data());
          if (role) found.push(role);
        });
      } catch {
        // Ignora errores puntuales de consulta.
      }
    }
    if (found.length) break;
  }
  return found;
}

async function resolveRoleFromFirestore(user) {
  const rawEmail = String(user.email || '').trim();
  const lowerEmail = rawEmail.toLowerCase();
  const foundRoles = [];

  for (const collectionName of USER_COLLECTIONS) {
    const roles = await findRolesInCollection(collectionName, user, rawEmail, lowerEmail);
    foundRoles.push(...roles);
    if (foundRoles.includes('admin')) break;
  }

  if (foundRoles.includes('admin')) return buildRoleState('admin', rawEmail);
  if (foundRoles.includes('editor')) return buildRoleState('editor', rawEmail);
  return buildRoleState('viewer', rawEmail);
}

export async function getUserRole() {
  const user = await waitForAuthUser();
  if (!user) {
    return buildRoleState('viewer', '');
  }
  const cacheKey = user.uid || user.email;
  if (!roleCache.has(cacheKey)) {
    roleCache.set(cacheKey, resolveRoleFromFirestore(user));
  }
  return roleCache.get(cacheKey);
}
