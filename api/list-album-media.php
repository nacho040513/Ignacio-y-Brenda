<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const FIREBASE_WEB_API_KEY = 'AIzaSyAFb2nTmv_GVWvihFtipmFgoeLkXUfgr24';

function respond(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    header('Allow: GET');
    respond(405, ['error' => 'Método no permitido.']);
}

$requestHeaders = function_exists('getallheaders') ? array_change_key_case(getallheaders(), CASE_LOWER) : [];
$authorization = $_SERVER['HTTP_AUTHORIZATION']
    ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
    ?? $requestHeaders['authorization']
    ?? '';
if (!preg_match('/^Bearer\s+(.+)$/i', $authorization, $matches)) {
    respond(401, ['error' => 'Inicia sesión para consultar el álbum.', 'code' => 'unauthenticated']);
}
$idToken = trim($matches[1]);

if (!function_exists('curl_init')) {
    respond(500, ['error' => 'El servidor no tiene habilitada la extensión cURL de PHP.']);
}
$curl = curl_init('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' . FIREBASE_WEB_API_KEY);
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode(['idToken' => $idToken]),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 8,
    CURLOPT_TIMEOUT => 15,
]);
$authRaw = curl_exec($curl);
$authStatus = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
curl_close($curl);
$authData = is_string($authRaw) ? json_decode($authRaw, true) : null;
$firebaseUser = is_array($authData) ? ($authData['users'][0] ?? null) : null;
if ($authStatus !== 200 || !is_array($firebaseUser) || !empty($firebaseUser['disabled'])) {
    respond(401, ['error' => 'Tu sesión venció. Inicia sesión de nuevo.', 'code' => 'unauthenticated']);
}

$scanRoots = [
    ['dir' => dirname(__DIR__) . '/assets/img/Albun', 'prefix' => 'img/Albun'],
    ['dir' => dirname(__DIR__) . '/assets/img/albun', 'prefix' => 'img/albun'],
    ['dir' => dirname(__DIR__) . '/assets/img/Viajes', 'prefix' => 'img/Viajes'],
    ['dir' => dirname(__DIR__) . '/assets/img/viajes', 'prefix' => 'img/viajes'],
    ['dir' => dirname(__DIR__) . '/assets/img/Videos', 'prefix' => 'img/Videos'],
    ['dir' => dirname(__DIR__) . '/assets/img/videos', 'prefix' => 'img/videos'],
];

$imageExtensions = ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'avif', 'heic', 'heif'];
$videoExtensions = ['mp4', 'webm', 'mov', 'm4v', 'ogv', 'ogg', '3gp', '3g2', 'mkv', 'avi', 'mpeg', 'mpg', 'ts', 'mts'];

function extractMediaTimestampMs(string $filePath, string $ext): int {
    if (in_array($ext, ['jpg', 'jpeg', 'jfif'], true) && function_exists('exif_read_data')) {
        $exif = @exif_read_data($filePath, 'EXIF', false);
        if (is_array($exif)) {
            $rawDate = $exif['DateTimeOriginal'] ?? $exif['DateTimeDigitized'] ?? $exif['DateTime'] ?? null;
            if (is_string($rawDate) && preg_match('/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/', $rawDate, $m)) {
                $dt = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', "{$m[1]}-{$m[2]}-{$m[3]} {$m[4]}:{$m[5]}:{$m[6]}", new DateTimeZone('America/Bogota'));
                if ($dt !== false) {
                    return $dt->getTimestamp() * 1000;
                }
            }
        }
    }
    $mtime = @filemtime($filePath);
    return is_int($mtime) && $mtime > 0 ? $mtime * 1000 : 0;
}

$files = [];
$visitedDirs = [];
$imageCount = 0;
$videoCount = 0;
foreach ($scanRoots as $root) {
    $directory = $root['dir'];
    if (!is_dir($directory)) continue;
    $realDir = realpath($directory);
    if ($realDir === false || isset($visitedDirs[$realDir])) continue;
    $visitedDirs[$realDir] = true;
    $baseLen = strlen(rtrim($directory, '/\\')) + 1;
    try {
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($directory, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::SELF_FIRST,
            RecursiveIteratorIterator::CATCH_GET_CHILD
        );

        foreach ($iterator as $fileInfo) {
            if (!$fileInfo->isFile()) continue;
            $name = $fileInfo->getFilename();
            if (str_starts_with($name, '.')) continue;
            $relativeSubpath = str_replace('\\', '/', substr($fileInfo->getPathname(), $baseLen));
            if (str_contains('/' . $relativeSubpath, '/.')) continue;

            $ext = strtolower($fileInfo->getExtension());
            $mediaType = null;
            if (in_array($ext, $imageExtensions, true)) {
                $mediaType = 'image';
                $imageCount += 1;
            } elseif (in_array($ext, $videoExtensions, true)) {
                $mediaType = 'video';
                $videoCount += 1;
            }
            if ($mediaType === null) continue;

            $files[] = [
                'name' => $name,
                'path' => $root['prefix'] . '/' . $relativeSubpath,
                'mediaType' => $mediaType,
                'timestampMs' => extractMediaTimestampMs($fileInfo->getPathname(), $ext),
            ];
        }
    } catch (Throwable) {
        continue;
    }
}

usort($files, static fn(array $a, array $b): int => $b['timestampMs'] <=> $a['timestampMs']);
respond(200, [
    'files' => $files,
    'stats' => [
        'total' => count($files),
        'images' => $imageCount,
        'videos' => $videoCount,
    ],
]);
