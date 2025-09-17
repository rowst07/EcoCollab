// services/FirestoreService.ts
import { User } from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  GeoPoint,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';

export type Role = 'user' | 'moderator' | 'admin';

/** 🔧 Util: remove chaves com undefined (Firestore não aceita undefined) */
function pruneUndefined<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const k of Object.keys(obj)) {
    const v = (obj as any)[k];
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

// ===================== USERS =====================

export type UserMinimalDoc = {
  id: string;                 // uid
  nome: string;               // display name
  email: string;              // email
  morada: string;             // endereço textual
  role: Role;                 // 'user' | 'moderator' | 'admin'
  dataCriacao: any;           // serverTimestamp()
  dataAtualizacao: any;       // serverTimestamp()
  status?: 'active' | 'inactive';
  deactivatedAt?: any | null; // serverTimestamp() quando inativado
};

export function userRef(uid: string) {
  return doc(collection(db, 'users'), uid);
}

/** Cria/sobrescreve (merge) doc mínimo do utilizador. */
export async function createUserDocumentStrict(
  u: User,
  data: { nome: string; email: string; morada: string; role: Role }
): Promise<void> {
  if (!u?.uid) throw new Error('Utilizador inválido ao criar documento.');
  const payload: UserMinimalDoc = {
    id: u.uid,
    nome: data.nome,
    email: data.email,
    morada: data.morada,
    role: data.role,
    status: 'active',
    deactivatedAt: null,
    dataCriacao: serverTimestamp(),
    dataAtualizacao: serverTimestamp(),
  };
  await setDoc(userRef(u.uid), payload, { merge: true });
}

/** Verifica existência de documento. */
export async function userDocumentExists(uid: string): Promise<boolean> {
  const snap = await getDoc(userRef(uid));
  return snap.exists();
}

/** Atualiza perfil mínimo permitido. */
export async function updateUserMinimalDoc(
  uid: string,
  data: Partial<Pick<UserMinimalDoc, 'nome' | 'email' | 'morada' | 'status' | 'deactivatedAt'>>
) {
  await updateDoc(userRef(uid), { ...data, dataAtualizacao: serverTimestamp() });
}

/** Leitura única do doc mínimo. */
export async function getUserMinimalDoc(uid: string) {
  const snap = await getDoc(userRef(uid));
  return snap.exists() ? (snap.data() as UserMinimalDoc) : null;
}

export type UserExtras = {
  telemovel?: string;
  fotoURL?: string;
  dataNasc?: string; // YYYY-MM-DD
};

/** Atualiza campos “extras” do perfil (sem mexer em role/id/dataCriacao). */
export async function updateUserExtrasDoc(uid: string, extras: UserExtras) {
  await updateDoc(userRef(uid), {
    ...extras,
    dataAtualizacao: serverTimestamp(),
  });
}

/** Subscrição em tempo-real ao doc do utilizador autenticado (helpers existentes). */
export function subscribeUserDoc(
  uid: string,
  callback: (data: (UserMinimalDoc & UserExtras) | null) => void
): Unsubscribe {
  return onSnapshot(userRef(uid), (snap) => {
    callback(snap.exists() ? (snap.data() as UserMinimalDoc & UserExtras) : null);
  });
}

/** Subscrição em tempo real à LISTA de utilizadores (ordenada por nome) — só leitura. */
export function subscribeUsers(
  onData: (users: (UserMinimalDoc & UserExtras)[]) => void
): Unsubscribe {
  const colRef = collection(db, 'users');
  const qy = query(colRef, orderBy('nome', 'asc'));
  return onSnapshot(qy, (snap) => {
    const list = snap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as any) }) as UserMinimalDoc & UserExtras
    );
    onData(list);
  });
}

/** Subscrição em tempo real ao PERFIL de um utilizador por ID — só leitura. */
export function subscribeUserById(
  uid: string,
  onData: (user: (UserMinimalDoc & UserExtras) | null) => void
): Unsubscribe {
  return onSnapshot(userRef(uid), (snap) => {
    onData(snap.exists() ? (({ id: snap.id, ...(snap.data() as any) }) as UserMinimalDoc & UserExtras) : null);
  });
}

/** (Opcional) Leitura única de TODOS os utilizadores, ordenados por nome — útil para pré-carregar. */
export async function getAllUsersOnce(): Promise<(UserMinimalDoc & UserExtras)[]> {
  const colRef = collection(db, 'users');
  const qy = query(colRef, orderBy('nome', 'asc'));
  const s = await getDocs(qy);
  return s.docs.map(
    (d) => ({ id: d.id, ...(d.data() as any) }) as UserMinimalDoc & UserExtras
  );
}

/** Marca a conta como inativa (não apaga) */
export async function deactivateAccount(uid: string) {
  await updateDoc(userRef(uid), {
    status: 'inactive',
    deactivatedAt: serverTimestamp(),
    dataAtualizacao: serverTimestamp(),
  });
}

/** Guard simples: dispara callback quando status === 'inactive' */
export function subscribeUserInactiveGuard(uid: string, onInactive: () => void): Unsubscribe {
  return onSnapshot(userRef(uid), (snap) => {
    if (!snap.exists()) return;
    const d = snap.data() as UserMinimalDoc;
    if (d.status === 'inactive') onInactive?.();
  });
}



// ===================== PONTOS DE RECOLHA =====================

export type PontoRecolhaStatus = 'pendente' | 'aprovado' | 'reprovado';

export type PontoRecolhaCreate = {
  nome: string;
  descricao?: string;
  endereco?: string;
  residuos: string[];
  localizacao: GeoPoint;
  fotoUrl?: string | null;
  criadoPor: string;
  criadoPorDisplay?: string | null;
  status: PontoRecolhaStatus; // "pendente" na criação
  favoritos?: string[];       // UIDs que marcaram favorito
};

export type PontoRecolhaDoc = PontoRecolhaCreate & {
  id: string;
  dataCriacao?: any;
  dataAtualizacao?: any;
};

const pontoRecolhaCol = collection(db, 'pontoRecolha');

/** Create */
export async function addPontoRecolha(data: PontoRecolhaCreate): Promise<string> {
  const docRef = await addDoc(pontoRecolhaCol, {
    ...data,
    favoritos: Array.isArray(data.favoritos) ? data.favoritos : [],
    dataCriacao: serverTimestamp(),
    dataAtualizacao: serverTimestamp(),
  });
  return docRef.id;
}

/** 🔹 helper de ref para documento de ponto */
export function pontoRecolhaDocRef(id: string) {
  return doc(pontoRecolhaCol, id);
}

/** 🔹 UPDATE parcial de ponto  */
export async function updatePontoRecolha(
  id: string,
  data: Partial<PontoRecolhaCreate> & { status?: PontoRecolhaStatus } & {
    // opcionalmente aceitar localizacao como objeto com lat/lng
    localizacao?: GeoPoint | { latitude: number; longitude: number };
  }
) {
  let patch: any = { ...data, dataAtualizacao: serverTimestamp() };

  // aceitar localizacao como { latitude, longitude } e converter para GeoPoint
  if (data.localizacao && !(data.localizacao instanceof GeoPoint)) {
    const loc = data.localizacao as any;
    if (
      typeof loc?.latitude === 'number' &&
      typeof loc?.longitude === 'number'
    ) {
      patch.localizacao = new GeoPoint(loc.latitude, loc.longitude);
    }
  }

  await updateDoc(pontoRecolhaDocRef(id), patch);
}

/** 🔹 DELETE ponto */
export async function deletePontoRecolha(id: string) {
  await deleteDoc(pontoRecolhaDocRef(id));
}

/** Shape usado pelo ecrã do mapa (HomeUser) */
export type PontoMarker = {
  id: string;
  nome: string;
  tipos: string[];         // mapeado de 'residuos'
  latitude: number;
  longitude: number;
  classificacao?: number;  // opcional
  morada?: string;         // mapeado de 'endereco'
  descricao?: string;
  fotoUrl?: string | null;
  status: PontoRecolhaStatus;
  favoritos?: string[];    // <<— exposto também no marker
};

/** Converte documento Firestore -> shape para o mapa */
export function mapPontoToMarker(d: PontoRecolhaDoc): PontoMarker | null {
  if (!d?.localizacao) return null;
  return {
    id: d.id,
    nome: d.nome,
    tipos: Array.isArray(d.residuos) ? d.residuos : [],
    latitude: d.localizacao.latitude,
    longitude: d.localizacao.longitude,
    classificacao: undefined,
    morada: d.endereco,
    descricao: d.descricao,
    fotoUrl: d.fotoUrl ?? null,
    status: d.status,
    favoritos: d.favoritos ?? [],
  };
}

/** Subscrição em tempo-real aos pontos (com filtro por status) */
export function subscribePontosRecolha(args: {
  statusEq?: PontoRecolhaStatus;
  statusIn?: PontoRecolhaStatus[];   // máx 10 valores
  onData: (markers: PontoMarker[]) => void;
}): Unsubscribe {
  const { statusEq, statusIn, onData } = args;

  let qy = query(pontoRecolhaCol);
  if (statusEq) qy = query(qy, where('status', '==', statusEq));
  if (statusIn && statusIn.length > 0) qy = query(qy, where('status', 'in', statusIn));
  qy = query(qy, orderBy('dataCriacao', 'desc'));

  return onSnapshot(qy, (snap) => {
    const list: PontoMarker[] = [];
    snap.forEach((docSnap) => {
      const raw = { id: docSnap.id, ...(docSnap.data() as any) } as PontoRecolhaDoc;
      const marker = mapPontoToMarker(raw);
      if (marker) list.push(marker);
    });
    onData(list);
  });
}

/** Lê uma única vez um ponto por ID e mapeia para o shape do mapa */
export async function getPontoRecolhaById(id: string): Promise<PontoMarker | null> {
  const dref = doc(pontoRecolhaCol, id);
  const snap = await getDoc(dref);
  if (!snap.exists()) return null;
  const raw = { id: snap.id, ...(snap.data() as any) } as PontoRecolhaDoc;
  return mapPontoToMarker(raw);
}

/** Subscreve em tempo-real a um ponto por ID (detalhes) -> shape marker */
export function subscribePontoRecolhaById(
  id: string,
  cb: (ponto: PontoMarker | null) => void
): Unsubscribe {
  const dref = doc(pontoRecolhaCol, id);
  return onSnapshot(dref, (snap) => {
    if (!snap.exists()) return cb(null);
    const raw = { id: snap.id, ...(snap.data() as any) } as PontoRecolhaDoc;
    cb(mapPontoToMarker(raw));
  });
}

/** 🔹 Lê uma única vez o DOC COMPLETO do ponto (não mapeado) */
export async function getPontoRecolhaFullById(id: string): Promise<PontoRecolhaDoc | null> {
  const dref = doc(pontoRecolhaCol, id);
  const snap = await getDoc(dref);
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as any) } as PontoRecolhaDoc;
}

/** 🔹 Subscrição ao DOC COMPLETO do ponto (não mapeado) */
export function subscribePontoRecolhaFullById(
  id: string,
  cb: (doc: PontoRecolhaDoc | null) => void
): Unsubscribe {
  const dref = doc(pontoRecolhaCol, id);
  return onSnapshot(dref, (snap) => {
    if (!snap.exists()) return cb(null);
    cb({ id: snap.id, ...(snap.data() as any) } as PontoRecolhaDoc);
  });
}

/** 🔹 Favoritos: adiciona/remove o uid do array `favoritos` de um ponto */
export async function updatePontoFavorito(id: string, uid: string, fav: boolean) {
  const dref = doc(pontoRecolhaCol, id);
  await updateDoc(dref, {
    favoritos: fav ? arrayUnion(uid) : arrayRemove(uid),
    dataAtualizacao: serverTimestamp(),
  });
}

/** 🔹 Lista em tempo real de pontos favoritos de um utilizador */
export function subscribePontosFavoritos(
  uid: string,
  onData: (list: PontoRecolhaDoc[]) => void
): Unsubscribe {
  const qy = query(pontoRecolhaCol, where('favoritos', 'array-contains', uid), orderBy('dataCriacao', 'desc'));
  return onSnapshot(qy, (snap) => {
    const list: PontoRecolhaDoc[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as PontoRecolhaDoc));
    onData(list);
  });
}




// ===================== REPORTES =====================

// Alargado para cobrir os fluxos existentes/atuais
export type ReporteStatus =
  | 'pendente'
  | 'em-analise'
  | 'resolvido'
  | 'aberto'       // retrocompat (se usado algures)
  | 'aprovado'     // retrocompat
  | 'reprovado';   // retrocompat

export type ReporteCreate = {
  pontoId: string;                 // doc.id do pontoRecolha
  tipo: string;                    // 'cheio' | 'partido' | ...
  descricao: string;
  fotoUrl?: string | null;
  fotosUrl?: string[];             // várias fotos (opcional)
  criadoPor: string;               // uid
  criadoPorDisplay?: string | null;
  status: ReporteStatus;           // 'pendente' na criação

  // 🧠 IA (opcionais)
  aiSugestaoTipo?: 'vidro' | 'papel' | 'plastico' | 'metal' | 'pilhas' | 'organico' | string | null;
  aiConfidence?: number | null; // 0..1
};

export type ReporteDoc = ReporteCreate & {
  id: string;
  dataCriacao?: any;
  dataAtualizacao?: any;
};

const reportesCol = collection(db, 'reportes');

/** Cria um reporte */
export async function addReporte(data: ReporteCreate): Promise<string> {
  const cleaned = pruneUndefined({
    ...data,
    fotoUrl: data.fotoUrl ?? null,
    fotosUrl: Array.isArray(data.fotosUrl) ? data.fotosUrl : [],
    aiSugestaoTipo: data.aiSugestaoTipo ?? null,
    aiConfidence: data.aiConfidence ?? null,
    dataCriacao: serverTimestamp(),
    dataAtualizacao: serverTimestamp(),
  });
  const ref = await addDoc(reportesCol, cleaned);
  return ref.id;
}

/** LISTA em tempo real de reportes (suporta statusEq e statusIn) */
export function subscribeReportes(args: {
  statusEq?: ReporteStatus;                 // igualdade (leve; ideal p/ KPIs)
  statusIn?: ReporteStatus[];               // lista de estados
  onData: (items: (ReporteDoc & { id: string })[]) => void;
  onError?: (e: any) => void;
}): Unsubscribe {
  const { statusEq, statusIn, onData, onError } = args;

  let qy = query(reportesCol);
  if (statusEq) {
    qy = query(qy, where('status', '==', statusEq));
  } else if (statusIn && statusIn.length) {
    qy = query(qy, where('status', 'in', statusIn));
  }
  qy = query(qy, orderBy('dataCriacao', 'desc'));

  return onSnapshot(
    qy,
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...(d.data() as any) })
      ) as (ReporteDoc & { id: string })[];
      onData(list);
    },
    (err) => {
      console.error('[subscribeReportes] onSnapshot error:', err);
      onError?.(err);
    }
  );
}

/** 🔎 Lista para moderação com filtros úteis (IA) */
export function subscribeReportesModeracao(
  opts: {
    statusIn?: ReporteStatus[];
    onlyWithAI?: boolean;
    minConfidence?: number; // 0..1
    pageSize?: number;
  },
  cb: (rows: ReporteDoc[]) => void
): Unsubscribe {
  const clauses: any[] = [orderBy('dataCriacao', 'desc')];

  // Where por status (máx 10)
  if (opts.statusIn?.length) {
    clauses.unshift(where('status', 'in', opts.statusIn));
  }
  // Where por existência de sugestão IA
  if (opts.onlyWithAI) {
    // Nota: '!= null' permite orderBy ('dataCriacao') em conjunto
    clauses.unshift(where('aiSugestaoTipo', '!=', null));
  }

  const qRef = query(reportesCol, ...clauses, limit(opts.pageSize ?? 100));

  return onSnapshot(qRef, (snap) => {
    let rows: ReporteDoc[] = [];
    snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as any) } as ReporteDoc));
    if (typeof opts.minConfidence === 'number') {
      rows = rows.filter((r) => (r.aiConfidence ?? 0) >= (opts.minConfidence ?? 0));
    }
    cb(rows);
  });
}

/** DETALHE do reporte em tempo real */
export function subscribeReporteById(
  id: string,
  cb: (d: (ReporteDoc & { id: string }) | null) => void
): Unsubscribe {
  const ref = doc(reportesCol, id);
  return onSnapshot(ref, (snap) => {
    if (!snap.exists()) return cb(null);
    cb({ id: snap.id, ...(snap.data() as any) } as ReporteDoc & { id: string });
  });
}

/** Atualizar ESTADO do reporte */
export async function updateReporteStatus(id: string, status: ReporteStatus) {
  const ref = doc(reportesCol, id);
  await updateDoc(ref, { status, dataAtualizacao: serverTimestamp() });
}



// ===================== STATS POR UTILIZADOR =====================

export type UserStats = {
  pontosCriados: number; // nº de documentos em /pontoRecolha com criadoPor == uid
  reportes: number;      // nº de documentos em /reportes com criadoPor == uid
};

/** Leitura única das contagens */
export async function getUserStats(uid: string): Promise<UserStats> {
  const pSnap = await getDocs(query(pontoRecolhaCol, where('criadoPor', '==', uid)));
  const rSnap = await getDocs(query(reportesCol, where('criadoPor', '==', uid)));
  return { pontosCriados: pSnap.size, reportes: rSnap.size };
}

/** Subscrição em tempo-real às contagens de pontos + reportes (callback recebe a combinação) */
export function subscribeUserStats(uid: string, cb: (stats: UserStats) => void): Unsubscribe {
  let current: UserStats = { pontosCriados: 0, reportes: 0 };

  const emit = () => cb({ ...current });

  const unsubPontos = onSnapshot(
    query(pontoRecolhaCol, where('criadoPor', '==', uid)),
    (snap) => {
      current.pontosCriados = snap.size;
      emit();
    }
  );

  const unsubReportes = onSnapshot(
    query(reportesCol, where('criadoPor', '==', uid)),
    (snap) => {
      current.reportes = snap.size;
      emit();
    }
  );

  return () => {
    unsubPontos();
    unsubReportes();
  };
}



// ===================== RETOMAS =====================

export type RetomaEstado = 'Ativa' | 'Reservada' | 'Concluída';

export type RetomaCreate = {
  nome: string;
  tipo: 'Doação' | 'Troca' | string;
  pontos: number;
  icon?: string;
  descricao?: string;
  fotoUrl?: string | null;
  quantidade?: string;
  condicao?: 'Novo' | 'Como novo' | 'Usado' | 'Para reciclar' | string;
  entrega?: 'Levantamento' | 'Entrega a combinar' | 'Envio' | string;
  local?: string;
  lat?: number | null;
  lng?: number | null;
  preferencias?: string;
  tags?: string[];
  validade?: string | null;
  estado: RetomaEstado;
  criadoPor: string;               // uid
  criadoPorDisplay?: string | null;
  contacto?: string | null;

  /** UIDs dos utilizadores que marcaram esta retoma como favorita */
  favoritos?: string[];
};

export type RetomaDoc = RetomaCreate & {
  id: string;
  dataCriacao?: any;
  dataAtualizacao?: any;
};

const retomasCol = collection(db, 'retomas');

/** Create */
export async function addRetoma(data: RetomaCreate): Promise<string> {
  const cleaned = pruneUndefined({
    ...data,
    fotoUrl: data.fotoUrl ?? null,
    lat: data.lat ?? null,
    lng: data.lng ?? null,
    validade: data.validade ?? null,
    contacto: data.contacto ?? null,
    favoritos: Array.isArray(data.favoritos) ? data.favoritos : [], // inicializa favoritos
    dataCriacao: serverTimestamp(),
    dataAtualizacao: serverTimestamp(),
  });
  const ref = await addDoc(retomasCol, cleaned);
  return ref.id;
}

/** Update (owner ou mod/admin pelas rules) */
export async function updateRetomaDoc(id: string, patch: Partial<RetomaCreate>) {
  const cleaned = pruneUndefined({
    ...patch,
    dataAtualizacao: serverTimestamp(),
  });
  const dref = doc(retomasCol, id);
  await updateDoc(dref, cleaned);
}

export function subscribeRetomasDisponiveis(args: {
  onData: (list: RetomaDoc[]) => void;
}): Unsubscribe {
  let qy = query(retomasCol, where('estado', '==', 'Ativa'), orderBy('dataCriacao', 'desc'));
  return onSnapshot(qy, (snap) => {
    const list: RetomaDoc[] = [];
    snap.forEach((docSnap) => {
      const d = { id: docSnap.id, ...(docSnap.data() as any) } as RetomaDoc;
      list.push(d);
    });
    args.onData(list);
  });
}

/** Subscrição: minhas retomas por UID, ordenadas por dataCriacao desc */
export function subscribeMinhasRetomas(args: {
  uid: string;
  onData: (list: RetomaDoc[]) => void;
}): Unsubscribe {
  let qy = query(retomasCol, where('criadoPor', '==', args.uid), orderBy('dataCriacao', 'desc'));
  return onSnapshot(qy, (snap) => {
    const list: RetomaDoc[] = [];
    snap.forEach((docSnap) => {
      const d = { id: docSnap.id, ...(docSnap.data() as any) } as RetomaDoc;
      list.push(d);
    });
    args.onData(list);
  });
}

/** Subscreve em tempo-real uma retoma por ID */
export function subscribeRetomaById(
  id: string,
  cb: (d: RetomaDoc | null) => void
): Unsubscribe {
  const dref = doc(retomasCol, id);
  return onSnapshot(dref, (snap) => {
    if (!snap.exists()) return cb(null);
    const raw = { id: snap.id, ...(snap.data() as any) } as RetomaDoc;
    cb(raw);
  });
}

// edita/atualiza apenas campos parciais permitidos pelas rules
export async function updateRetomaPartial(id: string, data: Partial<RetomaDoc>) {
  const dref = doc(retomasCol, id);
  const patch = pruneUndefined({
    ...data,
    dataAtualizacao: serverTimestamp(),
  });
  await updateDoc(dref, patch as any);
}

/** 🔹 Favoritos: adiciona/remove o uid do array `favoritos` de uma retoma */
export async function updateRetomaFavorite(id: string, uid: string, fav: boolean) {
  const dref = doc(retomasCol, id);
  await updateDoc(dref, {
    favoritos: fav ? arrayUnion(uid) : arrayRemove(uid),
    dataAtualizacao: serverTimestamp(),
  });
}

/** 🔹 Lista em tempo real de retomas favoritas de um utilizador */
export function subscribeUserFavorites(uid: string, onData: (list: RetomaDoc[]) => void): Unsubscribe {
  const qy = query(retomasCol, where('favoritos', 'array-contains', uid), orderBy('dataCriacao', 'desc'));
  return onSnapshot(qy, (snap) => {
    const list: RetomaDoc[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as RetomaDoc));
    onData(list);
  });
}

// utilitário simples para saber o role atual do utilizador
export async function getUserRole(uid: string): Promise<Role> {
  const snap = await getDoc(userRef(uid));
  if (!snap.exists()) return 'user';
  const data = snap.data() as any;
  return (data.role ?? 'user') as Role;
}

// ===================== AVALIAÇÕES =====================

export type AvaliacaoEstado = 'limpo' | 'cheio' | 'danificado' | 'inacessivel';

export type AvaliacaoCreate = {
  pontoId: string;
  /** opcional, se quiseres ligar várias avaliações à mesma rota */
  routeId?: string | null;

  /** estado observado no local (UI atual usa 'limpo' por omissão) */
  estado: AvaliacaoEstado;

  /** 1..5 (opcional) */
  rating?: number | null;

  /** comentário opcional */
  comentario?: string | null;

  /** se fizeres upload para Storage, grava aqui a URL final */
  fotoUrl?: string | null;

  /** auditoria */
  criadoPor: string;               // uid
  criadoPorDisplay?: string | null;
};

export type AvaliacaoDoc = AvaliacaoCreate & {
  id: string;
  dataCriacao?: any;
  dataAtualizacao?: any;
};

const avaliacoesCol = collection(db, 'avaliacoes');

/** Cria uma avaliação para um ponto, com validação e logs de erro. */
export async function addAvaliacao(data: AvaliacaoCreate): Promise<string> {
  // validações mínimas para evitar writes inválidos
  if (!data?.pontoId || !data?.criadoPor) {
    const err: any = new Error('invalid-args: pontoId e criadoPor são obrigatórios');
    err.code = 'invalid-args';
    // log no terminal
    console.error('[addAvaliacao] payload inválido', { data });
    throw err;
  }

  const cleaned = {
    ...data,
    routeId: data.routeId ?? null,
    rating: typeof data.rating === 'number' ? data.rating : null,
    comentario: data.comentario ?? null,
    fotoUrl: data.fotoUrl ?? null,
    dataCriacao: serverTimestamp(),
    dataAtualizacao: serverTimestamp(),
  };

  try {
    const ref = await addDoc(avaliacoesCol, cleaned);
    // log útil para debugging
    console.log('[addAvaliacao] created', { id: ref.id, pontoId: data.pontoId, criadoPor: data.criadoPor });
    return ref.id;
  } catch (e: any) {
    // log detalhado no terminal com código de erro do Firebase
    console.error('[addAvaliacao] Firestore error', { code: e?.code, message: e?.message, payload: cleaned });
    throw e;
  }
}

/** Subscrição às avaliações de um ponto (ordenadas por mais recentes). */
export function subscribeAvaliacoesByPonto(
  pontoId: string,
  onData: (rows: AvaliacaoDoc[]) => void,
  maxRows = 100
): Unsubscribe {
  const qRef = query(
    avaliacoesCol,
    where('pontoId', '==', pontoId),
    orderBy('dataCriacao', 'desc'),
    limit(maxRows)
  );
  return onSnapshot(qRef, (snap) => {
    const rows: AvaliacaoDoc[] = [];
    snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as any) } as AvaliacaoDoc));
    onData(rows);
  });
}

/**
 * Resumo rápido (média e contagem) por ponto, calculado no cliente.
 */
export function subscribeAvaliacaoResumo(
  pontoId: string,
  onData: (summary: { avg: number | null; count: number; lastEstado: AvaliacaoEstado | null }) => void,
  maxRows = 100
): Unsubscribe {
  return subscribeAvaliacoesByPonto(pontoId, (rows) => {
    const ratings = rows.map(r => r.rating).filter((n): n is number => typeof n === 'number' && isFinite(n));
    const count = ratings.length;
    const avg = count ? Number((ratings.reduce((a, b) => a + b, 0) / count).toFixed(2)) : null;
    const lastEstado = rows[0]?.estado ?? null;
    onData({ avg, count, lastEstado });
  }, maxRows);
}

// ===================== ROTAS (HISTÓRICO) =====================

export type RotaStatus = 'rascunho' | 'em-curso' | 'cancelada' | 'concluida';

export type RotaConcluida = {
  id: string;
  uid: string;                // utilizador dono da rota
  nome?: string;              // opcional: “Rota X”
  origem?: string;            // ex.: “Casa” ou endereço
  destino?: string;           // ex.: “Ecoponto Rua X”
  distanciaKm?: number;       // distância total (km)
  duracaoMin?: number;        // duração total (min)
  dataConclusao?: any;        // Timestamp | Date | ISO | {seconds:number}
  status?: RotaStatus;        // deve ser "concluida" para aparecer no histórico
};

const rotasCol = collection(db, 'rotas');

/** (Opcional) Criar registo de rota concluída */
export async function addRotaConcluida(data: Omit<RotaConcluida, 'id'>): Promise<string> {
  const cleaned = pruneUndefined({
    ...data,
    status: data.status ?? 'concluida',
    dataConclusao: data.dataConclusao ?? serverTimestamp(),
    dataAtualizacao: serverTimestamp(),
  });
  const ref = await addDoc(rotasCol, cleaned as any);
  return ref.id;
}

/** Subscrição às rotas concluídas do utilizador, mais recentes primeiro */
export function subscribeRotasConcluidas(
  uid: string,
  onData: (list: RotaConcluida[]) => void
): Unsubscribe {
  // Nota: esta query com where+where+orderBy pode pedir um índice composto no Firestore.
  // Se o console acusar erro, cria o índice (uid ==, status ==, orderBy dataConclusao desc).
  const qy = query(
    rotasCol,
    where('uid', '==', uid),
    where('status', '==', 'concluida'),
    orderBy('dataConclusao', 'desc')
  );
  return onSnapshot(qy, (snap) => {
    const list: RotaConcluida[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    onData(list);
  });
}

/** (Opcional) Detalhe de rota por ID */
export function subscribeRotaById(
  id: string,
  cb: (d: RotaConcluida | null) => void
): Unsubscribe {
  const ref = doc(rotasCol, id);
  return onSnapshot(ref, (snap) => {
    if (!snap.exists()) return cb(null);
    cb({ id: snap.id, ...(snap.data() as any) } as RotaConcluida);
  });
}
