<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const FIREBASE_PROJECT_ID = 'bd-amor09';
// Firebase Web API keys are public identifiers; authorization is enforced by the ID token and role check below.
const FIREBASE_WEB_API_KEY = 'AIzaSyAFb2nTmv_GVWvihFtipmFgoeLkXUfgr24';
const MAX_UPLOAD_BYTES = 104857600;

function respond(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function firebaseRequest(string $url, array $payload, ?string $idToken = null): array {
    if (!function_exists('curl_init')) {
        respond(500, ['error' => 'El servidor no tiene habilitada la extensión cURL de PHP.']);
    }
    $headers = ['Content-Type: application/json'];
    if ($idToken !== null) $headers[] = 'Authorization: Bearer ' . $idToken;
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload),
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 15,
    ]);
    $response = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    $decoded = is_string($response) ? json_decode($response, true) : null;
    if (!is_array($decoded)) $decoded = [];
    return [$status, $decoded];
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405, ['error' => 'Método no permitido.']);
}

$requestHeaders = function_exists('getallheaders') ? array_change_key_case(getallheaders(), CASE_LOWER) : [];
$authorization = $_SERVER['HTTP_AUTHORIZATION']
    ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
    ?? $requestHeaders['authorization']
    ?? '';
if (!preg_match('/^Bearer\s+(.+)$/i', $authorization, $matches)) {
    respond(401, ['error' => 'Inicia sesión para subir archivos.', 'code' => 'unauthenticated']);
}
$idToken = trim($matches[1]);

[$authStatus, $authResponse] = firebaseRequest(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' . FIREBASE_WEB_API_KEY,
    ['idToken' => $idToken]
);
$firebaseUser = $authResponse['users'][0] ?? null;
if ($authStatus !== 200 || !is_array($firebaseUser) || !empty($firebaseUser['disabled'])) {
    respond(401, ['error' => 'Tu sesión venció. Inicia sesión de nuevo e inténtalo.', 'code' => 'unauthenticated']);
}
function firebaseGetRequest(string $url, string $idToken): array {
    if (!function_exists('curl_init')) {
        respond(500, ['error' => 'El servidor no tiene habilitada la extensión cURL de PHP.']);
    }
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_HTTPGET => true,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $idToken, 'Accept: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 15,
    ]);
    $response = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    $decoded = is_string($response) ? json_decode($response, true) : null;
    if (!is_array($decoded)) $decoded = [];
    return [$status, $decoded];
}

function readRoleFromFirestoreDoc(array $doc): string {
    $fields = $doc['fields'] ?? [];
    if (!is_array($fields)) return '';
    foreach (['rol', 'Rol', 'role'] as $key) {
        $raw = strtolower(trim((string) ($fields[$key]['stringValue'] ?? '')));
        if (in_array($raw, ['admin', 'editor'], true)) return $raw;
    }
    return '';
}

$rawEmail = trim((string) ($firebaseUser['email'] ?? ''));
$email = strtolower($rawEmail);
$uid = trim((string) ($firebaseUser['localId'] ?? ''));
if ($email === '' && $uid === '') {
    respond(403, ['error' => 'No pudimos identificar el correo de tu cuenta.', 'code' => 'permission-denied']);
}

// Valida rol admin o editor en las colecciones usuarios / usuario (por ID de documento o correo/Correo/email).
$canUpload = false;
$docIds = array_values(array_unique(array_filter([$uid, $email, $rawEmail], static fn(string $v): bool => $v !== '')));
$emailsToQuery = array_values(array_unique(array_filter([$email, $rawEmail], static fn(string $v): bool => $v !== '')));
foreach (['usuarios', 'usuario'] as $collectionId) {
    foreach ($docIds as $docId) {
        [$docStatus, $docResponse] = firebaseGetRequest(
            'https://firestore.googleapis.com/v1/projects/' . FIREBASE_PROJECT_ID . '/databases/(default)/documents/' . $collectionId . '/' . rawurlencode($docId),
            $idToken
        );
        if ($docStatus === 200 && readRoleFromFirestoreDoc($docResponse) !== '') {
            $canUpload = true;
            break 2;
        }
    }
    foreach (['correo', 'Correo', 'email'] as $emailField) {
        foreach ($emailsToQuery as $queryEmail) {
            $roleQuery = [
                'structuredQuery' => [
                    'from' => [['collectionId' => $collectionId]],
                    'where' => ['fieldFilter' => [
                        'field' => ['fieldPath' => $emailField],
                        'op' => 'EQUAL',
                        'value' => ['stringValue' => $queryEmail],
                    ]],
                    'limit' => 10,
                ],
            ];
            [$roleStatus, $roleResponse] = firebaseRequest(
                'https://firestore.googleapis.com/v1/projects/' . FIREBASE_PROJECT_ID . '/databases/(default)/documents:runQuery',
                $roleQuery,
                $idToken
            );
            if ($roleStatus === 200) {
                foreach ($roleResponse as $result) {
                    if (is_array($result['document'] ?? null) && readRoleFromFirestoreDoc($result['document']) !== '') {
                        $canUpload = true;
                        break 4;
                    }
                }
            }
        }
    }
}
if (!$canUpload) respond(403, ['error' => 'Solo una cuenta con rol admin o editor puede cargar archivos.', 'code' => 'permission-denied']);

$folder = (string) ($_POST['folder'] ?? '');
if (!in_array($folder, ['Albun', 'Ubicaciones', 'videos'], true)) {
    respond(400, ['error' => 'La carpeta de destino no es válida.', 'code' => 'invalid-folder']);
}
if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
    respond(400, ['error' => 'Selecciona un archivo para subir.', 'code' => 'missing-file']);
}
$file = $_FILES['file'];
if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    $status = in_array((int) $file['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 413 : 400;
    respond($status, ['error' => $status === 413 ? 'El servidor rechazó el archivo por su tamaño. Reduce el archivo o aumenta el límite de carga de PHP en Hostinger.' : 'No se pudo recibir el archivo. Vuelve a seleccionarlo.']);
}
$size = (int) ($file['size'] ?? 0);
if ($size < 1 || $size > MAX_UPLOAD_BYTES) {
    respond(413, ['error' => 'El archivo debe pesar menos de 100 MB.', 'code' => 'file-too-large']);
}

$mime = strtolower((string) ((new finfo(FILEINFO_MIME_TYPE))->file((string) $file['tmp_name']) ?: ''));
$videoExtensions = [
    'video/mp4' => 'mp4',
    'application/mp4' => 'mp4',
    'video/webm' => 'webm',
    'video/quicktime' => 'mov',
    'video/x-quicktime' => 'mov',
    'video/ogg' => 'ogv',
    'video/x-m4v' => 'm4v',
    'video/3gpp' => '3gp',
    'video/3gpp2' => '3g2',
    'video/x-matroska' => 'mkv',
    'video/x-msvideo' => 'avi',
    'video/mpeg' => 'mpeg',
    'video/mp2t' => 'ts',
];
$imageExtensions = [
    'image/jpeg' => 'jpg', 'image/pjpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp',
    'image/gif' => 'gif', 'image/avif' => 'avif', 'image/heic' => 'heic',
    'image/heif' => 'heif',
];
$allowedVideoExts = ['mp4', 'webm', 'mov', 'm4v', 'ogv', 'ogg', '3gp', '3g2', 'mkv', 'avi', 'mpeg', 'mpg', 'ts', 'mts'];
$allowedImageExts = ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'avif', 'heic', 'heif'];
$extensions = $folder === 'videos' ? $videoExtensions : array_merge($imageExtensions, $videoExtensions);
$resolvedExt = $extensions[$mime] ?? null;
if ($resolvedExt === null && ($mime === '' || $mime === 'application/octet-stream' || str_starts_with($mime, 'video/'))) {
    $originalExt = strtolower((string) pathinfo((string) ($file['name'] ?? ''), PATHINFO_EXTENSION));
    $fallbackPool = $folder === 'videos' ? $allowedVideoExts : array_merge($allowedImageExts, $allowedVideoExts);
    if (in_array($originalExt, $fallbackPool, true)) {
        $resolvedExt = $originalExt === 'jpeg' || $originalExt === 'jfif' ? 'jpg' : $originalExt;
    }
}
if ($resolvedExt === null) {
    respond(415, [
        'error' => $folder === 'videos'
            ? 'El archivo debe ser un video compatible (MP4, WebM, MOV, M4V, 3GP u OGV).'
            : 'El archivo no es una imagen o un video compatible.',
        'code' => 'unsupported-media',
    ]);
}

$isRootVideos = $folder === 'videos';
$directory = $isRootVideos
    ? dirname(__DIR__) . '/videos'
    : dirname(__DIR__) . '/assets/img/' . $folder;
$publicDirLabel = $isRootVideos ? 'videos' : 'assets/img/' . $folder;
if (!is_dir($directory) && !mkdir($directory, 0755, true) && !is_dir($directory)) {
    respond(500, ['error' => 'No se pudo crear la carpeta de destino en Hostinger.']);
}
if (!is_writable($directory)) {
    respond(500, ['error' => 'Hostinger no permite escribir en ' . $publicDirLabel . '. Revisa los permisos de esa carpeta.']);
}
$filename = bin2hex(random_bytes(16)) . '.' . $resolvedExt;
$targetPath = $directory . '/' . $filename;
if (!move_uploaded_file((string) $file['tmp_name'], $targetPath)) {
    respond(500, ['error' => 'No se pudo guardar el archivo en Hostinger. Revisa los permisos y el límite de carga de PHP.']);
}
@chmod($targetPath, 0644);

$relativePath = $isRootVideos ? 'videos/' . $filename : 'img/' . $folder . '/' . $filename;
respond(201, ['path' => $relativePath]);
