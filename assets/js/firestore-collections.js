import { auth, db, waitForAuthUser } from './firebase-client.js?v=20261201';
import { fieldReader, readText, readTags, readBool } from './firestore-fields.js?v=20261201';
import { collection, getDocs, addDoc, Timestamp, serverTimestamp, doc, updateDoc, deleteDoc } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';

function creatorFields() {
  const email = auth.currentUser?.email;
  if (!email) {
    const error = new Error('Se requiere una sesión autenticada para crear el registro.');
    error.code = 'unauthenticated';
    throw error;
  }
  return { CreadoPor: email, CreadoEn: serverTimestamp() };
}

// Los nombres de colección son sensibles a mayúsculas: "Ubicaciones", "Albun", "Timeline", "Futuro", "blogicito" e "Ingresos".
export async function getAlbumDocuments() {
  await waitForAuthUser();
  const snapshot = await getDocs(collection(db, 'Albun'));
  return snapshot.docs.map((document) => {
    const field = fieldReader(document.data());
    return {
      id: document.id,
      titulo: readText(field, 'titulo') || readText(field, 'nombre'),
      descripcion: readText(field, 'descripcion'),
      categoria: readText(field, 'categoria'),
      lugar: readText(field, 'lugar'),
      rutaImagen: readText(field, 'rutaimagen') || readText(field, 'rutavideo') || readText(field, 'video') || readText(field, 'url'),
      tipo: readText(field, 'tipo'),
      fecha: field('fecha', null),
      tags: readTags(field),
      favorito: readBool(field, 'favorito'),
      idUbicaciones: readText(field, 'id_ubicaciones'),
      creadoPor: readText(field, 'creadopor'),
      creadoEn: field('creadoen', null)
    };
  });
}

export async function getAlbumLocationReferences() {
  await waitForAuthUser();
  const snapshot = await getDocs(collection(db, 'Ubicaciones'));
  return snapshot.docs.map((document) => {
    const field = fieldReader(document.data());
    return { id: document.id, nombre: readText(field, 'nombre', 'Ubicación sin nombre') };
  });
}

export async function createAlbumDocument({ titulo = '', descripcion = '', categoria, lugar = '', rutaImagen, tags = [], idUbicaciones = '', fecha = null, favorito = false }) {
  const metadata = creatorFields();
  const reference = await addDoc(collection(db, 'Albun'), {
    Titulo: titulo,
    Descripcion: descripcion,
    Categoria: categoria,
    Lugar: lugar,
    RutaImagen: rutaImagen,
    Tags: tags,
    Favorito: Boolean(favorito),
    id_ubicaciones: idUbicaciones || null,
    Fecha: fecha ? Timestamp.fromDate(fecha) : null,
    ...metadata
  });
  return { id: reference.id, creadoPor: metadata.CreadoPor, creadoEn: new Date() };
}

export async function updateAlbumDocument(id, { titulo = '', descripcion = '', categoria, lugar = '', rutaImagen, tags = [], idUbicaciones = '', fecha = null, favorito = false }) {
  await updateDoc(doc(db, 'Albun', id), {
    Titulo: titulo,
    Descripcion: descripcion,
    Categoria: categoria,
    Lugar: lugar,
    RutaImagen: rutaImagen,
    Tags: tags,
    Favorito: Boolean(favorito),
    id_ubicaciones: idUbicaciones || null,
    Fecha: fecha ? Timestamp.fromDate(fecha) : null
  });
}

export async function deleteAlbumDocument(id) {
  await deleteDoc(doc(db, 'Albun', id));
}

export async function getTimelineDocuments() {
  await waitForAuthUser();
  const snapshot = await getDocs(collection(db, 'Timeline'));
  return snapshot.docs.map((document) => {
    const field = fieldReader(document.data());
    return {
      id: document.id,
      titulo: readText(field, 'titulo') || readText(field, 'nombre'),
      descripcion: readText(field, 'descripcion'),
      lugar: readText(field, 'lugar'),
      rutaImagen: readText(field, 'rutaimagen') || readText(field, 'rutavideo') || readText(field, 'video') || readText(field, 'url'),
      tipo: readText(field, 'tipo'),
      fecha: field('fecha', null),
      favorito: readBool(field, 'favorito'),
      tags: readTags(field),
      creadoPor: readText(field, 'creadopor'),
      creadoEn: field('creadoen', null)
    };
  }).sort((first, second) => (first.fecha?.toMillis?.() ?? 0) - (second.fecha?.toMillis?.() ?? 0));
}

// Los nombres de campo replican los del documento existente en Timeline.
export async function createTimelineDocument({ titulo, descripcion, lugar, fecha, favorito, tags }) {
  const reference = await addDoc(collection(db, 'Timeline'), {
    Titulo: titulo,
    'Descripción': descripcion,
    Lugar: lugar,
    Fecha: fecha ? Timestamp.fromDate(fecha) : null,
    Favorito: Boolean(favorito),
    Tags: tags,
    ...creatorFields()
  });
  return reference.id;
}

export async function updateTimelineDocument(id, { titulo, descripcion, lugar, fecha, favorito, tags }) {
  await updateDoc(doc(db, 'Timeline', id), {
    Titulo: titulo,
    'Descripción': descripcion,
    Lugar: lugar,
    Fecha: fecha ? Timestamp.fromDate(fecha) : null,
    Favorito: Boolean(favorito),
    Tags: tags
  });
}

export async function deleteTimelineDocument(id) {
  await deleteDoc(doc(db, 'Timeline', id));
}

function localDateToDate(value) {
  if (!value) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

function timestampToLocalDate(timestamp) {
  if (!timestamp?.toDate) return '';
  const date = timestamp.toDate();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// Futuro guarda metas y sueños en una colección, diferenciados por Tipo.
export async function getFutureDocuments() {
  await waitForAuthUser();
  const snapshot = await getDocs(collection(db, 'Futuro'));
  return snapshot.docs.map((document) => {
    const field = fieldReader(document.data());
    return {
      id: document.id,
      type: readText(field, 'tipo', 'meta').toLowerCase() === 'sueño' ? 'dream' : 'goal',
      title: readText(field, 'titulo') || readText(field, 'nombre'),
      date: timestampToLocalDate(field('fecha', null)),
      done: readBool(field, 'completado'),
      creadoPor: readText(field, 'creadopor'),
      creadoEn: field('creadoen', null)
    };
  }).sort((first, second) => first.title.localeCompare(second.title, 'es'));
}

export async function createFutureDocument({ type, title, date = '' }) {
  const metadata = creatorFields();
  const reference = await addDoc(collection(db, 'Futuro'), {
    Tipo: type === 'dream' ? 'sueño' : 'meta',
    Titulo: title,
    Fecha: localDateToDate(date) ? Timestamp.fromDate(localDateToDate(date)) : null,
    Completado: false,
    ...metadata
  });
  return { id: reference.id, creadoPor: metadata.CreadoPor, creadoEn: new Date() };
}

export async function updateFutureDocument(id, changes) {
  const data = { ActualizadoEn: Timestamp.now() };
  if ('title' in changes) data.Titulo = changes.title;
  if ('date' in changes) data.Fecha = localDateToDate(changes.date) ? Timestamp.fromDate(localDateToDate(changes.date)) : null;
  if ('done' in changes) data.Completado = Boolean(changes.done);
  await updateDoc(doc(db, 'Futuro', id), data);
}

export async function deleteFutureDocument(id) {
  await deleteDoc(doc(db, 'Futuro', id));
}
