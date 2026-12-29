<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\PasswordResetController;
use App\Http\Controllers\Api\BroadcastController;
use App\Http\Controllers\Api\LotePublicoController;
use App\Http\Controllers\Api\MenuController;
use App\Http\Controllers\Api\OrderController;
use App\Http\Controllers\Api\Plazoleta\AuthController as PlazoletaAuthController;
use App\Http\Controllers\Api\Plazoleta\LocalController as PlazoletaLocalController;
use App\Http\Controllers\Api\Plazoleta\MesaController as PlazoletaMesaController;
use App\Http\Controllers\Api\Plazoleta\PlazoletaController;
use App\Http\Controllers\Api\Plazoleta\PlanController as PlazoletaPlanController;
use App\Http\Controllers\Api\Plataforma\AuthController as PlataformaAuthController;
use App\Http\Controllers\Api\Plataforma\CuentaController as PlataformaCuentaController;
use App\Http\Controllers\Api\Plataforma\PagoController as PlataformaPagoController;
use App\Http\Controllers\Api\Plataforma\PlanController as PlataformaPlanController;
use App\Http\Controllers\Api\Plataforma\ResumenController as PlataformaResumenController;
use App\Http\Controllers\Api\Plataforma\SolicitudController as PlataformaSolicitudController;
use App\Http\Controllers\Api\TableController;
use App\Http\Controllers\Api\CartaFotoController;
use App\Http\Controllers\Api\CategoryController;
use App\Http\Controllers\Api\ProductController;
use App\Http\Controllers\Api\ProductIngredientController;
use App\Http\Controllers\Api\AdditionalGroupController;
use App\Http\Controllers\Api\IngredientController;
use App\Http\Controllers\Api\InventoryController;
use App\Http\Controllers\Api\CustomerController;
use App\Http\Controllers\Api\PaymentController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\FinancialController;
use App\Http\Controllers\Api\FixedCostController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\ShiftController;
use App\Http\Controllers\Api\SubscriptionController;
use App\Http\Controllers\Api\PlanController;
use App\Http\Controllers\Api\PlanRequestController;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\ZoneController;
use App\Http\Controllers\Api\WhatsappController;

// ── Rutas públicas ──────────────────────────────────────────────────────────

// Cada límite lleva su prefijo: sin él, todos los `throttle:` públicos cuentan
// en un mismo contador por IP, y los móviles consultando la mesa desde el wifi
// del local dejaban sin cupo a los pedidos y hasta al login del personal.

// Alta de un restaurante nuevo. Límite por hora: crea datos sin autenticar.
// Diez y no tres: los locales de una plazoleta se dan de alta el mismo día y
// desde el mismo wifi.
Route::post('/auth/register', [AuthController::class, 'register'])->middleware('throttle:10,60,registro');

// Límite estricto: el login es el blanco natural de un ataque de fuerza bruta.
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:5,1,login');

// Recuperar la contraseña. Cupos propios: pedir enlaces no debe gastar los
// intentos de login, y cada envío es un correo que sale de la cuenta de Gmail.
Route::post('/auth/forgot-password', [PasswordResetController::class, 'solicitar'])
    ->middleware('throttle:5,60,recuperar');
Route::post('/auth/reset-password', [PasswordResetController::class, 'restablecer'])
    ->middleware('throttle:10,60,restablecer');

// El administrador de la plazoleta tiene su propia puerta, con sus propios cupos.
Route::post('/auth/plazoleta/register', [PlazoletaAuthController::class, 'register'])
    ->middleware('throttle:3,60,registro-plazoleta');
Route::post('/auth/plazoleta/login', [PlazoletaAuthController::class, 'login'])
    ->middleware('throttle:5,1,login-plazoleta');

// Los planes a la venta, para la portada y el panel.
Route::get('/plans', [PlanController::class, 'index'])->middleware('throttle:60,1,planes');

// El administrador de Talva. Sin registro: la cuenta se crea con
// `php artisan platform:admin`. Límite aún más estricto que el del personal.
Route::post('/auth/plataforma/login', [PlataformaAuthController::class, 'login'])
    ->middleware('throttle:5,1,login-plataforma');

// Broadcasting auth — requiere Sanctum pero va fuera del grupo para mayor compatibilidad
Route::post('/broadcasting/auth', [BroadcastController::class, 'auth'])
    ->middleware('auth:sanctum');

// Menú público — cliente escanea QR, no necesita token
Route::get('/menu/{restaurantSlug}', [MenuController::class, 'public'])->middleware('throttle:60,1,menu');

// Lo que la mesa lleva pedido, para el propio comensal. El código del QR hace
// de credencial: quien lo tiene está sentado en esa mesa. Se consulta en bucle
// mientras la carta está abierta, así que el límite es más holgado.
Route::get('/menu/{restaurantSlug}/mesa/{qrCode}', [MenuController::class, 'tableState'])
    ->middleware('throttle:120,1,estado-mesa');

// Abrir la mesa: el primero que escanea recibe el código. El cupo es de cada
// mesa (ver AppServiceProvider), porque todas salen por la misma IP.
Route::post('/menu/{restaurantSlug}/mesa/{qrCode}/abrir', [MenuController::class, 'openTable'])
    ->middleware('throttle:abrir-mesa');

// Llamar al mesero o pedir la cuenta. También con cupo por mesa.
Route::post('/menu/{restaurantSlug}/mesa/{qrCode}/llamar', [MenuController::class, 'callWaiter'])
    ->middleware('throttle:llamar-mesero');

// Crear pedidos sin autenticar necesita freno: es la ruta más abusable.
Route::post('/orders/qr', [OrderController::class, 'storeFromQr'])->middleware('throttle:10,1,pedido-qr');

// La carta del lote: el QR de una mesa compartida de plazoleta. Mismos cupos
// que las de un local, con sus propios prefijos.
Route::get('/lote/{slug}', [LotePublicoController::class, 'show'])->middleware('throttle:60,1,lote');
Route::get('/lote/{slug}/mesa/{qrCode}', [LotePublicoController::class, 'tableState'])
    ->middleware('throttle:120,1,estado-mesa-lote');
Route::post('/lote/{slug}/mesa/{qrCode}/abrir', [LotePublicoController::class, 'openTable'])
    ->middleware('throttle:abrir-mesa');
Route::post('/lote/{slug}/mesa/{qrCode}/llamar', [LotePublicoController::class, 'callWaiter'])
    ->middleware('throttle:llamar-mesero');
Route::post('/orders/lote', [OrderController::class, 'storeFromLote'])->middleware('throttle:10,1,pedido-lote');

// WhatsApp webhook — Meta verifica con GET, envía mensajes con POST
Route::get('/webhook/whatsapp',  [WhatsappController::class, 'verify']);
Route::post('/webhook/whatsapp', [WhatsappController::class, 'webhook'])->middleware('throttle:300,1,whatsapp');

// ── Rutas protegidas ─────────────────────────────────────────────────────────

Route::middleware(['auth:sanctum', 'food_court.scope'])->prefix('plazoleta')->group(function () {
    Route::get('/me',      [PlazoletaAuthController::class, 'me']);
    Route::post('/logout', [PlazoletaAuthController::class, 'logout']);

    // Ajustes del lote y su código
    Route::get('/',        [PlazoletaController::class, 'show']);
    Route::put('/',        [PlazoletaController::class, 'update']);
    Route::post('/codigo', [PlazoletaController::class, 'regenerarCodigo']);

    // Locales y mesas compartidas
    Route::get('/locales',                 [PlazoletaLocalController::class, 'index']);
    Route::delete('/locales/{restaurant}', [PlazoletaLocalController::class, 'destroy']);
    Route::get('/mesas',           [PlazoletaMesaController::class, 'index']);
    Route::post('/mesas',          [PlazoletaMesaController::class, 'store']);
    Route::put('/mesas/{mesa}',    [PlazoletaMesaController::class, 'update']);
    Route::delete('/mesas/{mesa}', [PlazoletaMesaController::class, 'destroy']);

    // El plan del lote, aparte del de cada local
    Route::get('/plan',                          [PlazoletaPlanController::class, 'show']);
    Route::post('/plan-requests',                [PlazoletaPlanController::class, 'store']);
    Route::delete('/plan-requests/{planRequest}', [PlazoletaPlanController::class, 'destroy']);
});

Route::middleware(['auth:sanctum', 'platform.scope'])->prefix('plataforma')->group(function () {
    Route::get('/me',      [PlataformaAuthController::class, 'me']);
    Route::post('/logout', [PlataformaAuthController::class, 'logout']);

    Route::get('/resumen', PlataformaResumenController::class);

    Route::get('/restaurantes',                      [PlataformaCuentaController::class, 'restaurantes']);
    Route::get('/restaurantes/{restaurant}',         [PlataformaCuentaController::class, 'restaurante']);
    Route::post('/restaurantes/{restaurant}/plan',   [PlataformaCuentaController::class, 'planRestaurante']);
    Route::put('/restaurantes/{restaurant}/estado',  [PlataformaCuentaController::class, 'estadoRestaurante']);

    Route::get('/plazoletas',                        [PlataformaCuentaController::class, 'plazoletas']);
    Route::get('/plazoletas/{foodCourt}',            [PlataformaCuentaController::class, 'plazoleta']);
    Route::post('/plazoletas/{foodCourt}/plan',      [PlataformaCuentaController::class, 'planPlazoleta']);
    Route::put('/plazoletas/{foodCourt}/estado',     [PlataformaCuentaController::class, 'estadoPlazoleta']);

    Route::get('/solicitudes',                             [PlataformaSolicitudController::class, 'index']);
    Route::post('/solicitudes/{planRequest}/aprobar',      [PlataformaSolicitudController::class, 'aprobar']);
    Route::post('/solicitudes/{planRequest}/rechazar',     [PlataformaSolicitudController::class, 'rechazar']);

    Route::get('/planes',          [PlataformaPlanController::class, 'index']);
    Route::post('/planes',         [PlataformaPlanController::class, 'store']);
    Route::put('/planes/{plan}',   [PlataformaPlanController::class, 'update']);

    Route::get('/pagos', [PlataformaPagoController::class, 'index']);
});

Route::middleware(['auth:sanctum', 'restaurant.scope'])->group(function () {

    // Auth
    Route::get('/auth/me',       [AuthController::class, 'me']);
    Route::post('/auth/logout',  [AuthController::class, 'logout']);

    // Pedidos
    Route::apiResource('orders', OrderController::class);
    Route::patch('/orders/{order}/status', [OrderController::class, 'updateStatus']);
    // Un plato compartido: cada comensal paga su parte.
    Route::post('/orders/{order}/items/{item}/split', [OrderController::class, 'splitItem'])
        ->middleware('role:admin,waiter,cashier');
    // Cuánto tarda la cocina ahora mismo: nivel, cola y promedio de la última hora.
    Route::get('/kitchen/load', fn(\Illuminate\Http\Request $r, \App\Services\CargaCocina $c) =>
        response()->json($c->estado($r->input('restaurant_id'))));

    // Mesas
    Route::apiResource('tables', TableController::class);
    Route::get('/tables/{table}/orders', [TableController::class, 'activeOrders']);
    Route::post('/tables/{table}/atender', [TableController::class, 'attend']);
    // La caja puede atender un aviso, pero reiniciar el código es de sala.
    Route::post('/tables/{table}/reiniciar-codigo', [TableController::class, 'resetCode'])
        ->middleware('role:admin,waiter');

    // Menú (gestión)
    Route::apiResource('categories',        CategoryController::class);
    Route::apiResource('products',          ProductController::class);
    Route::apiResource('additional-groups', AdditionalGroupController::class);

    // Inventario — módulo completo sujeto al plan
    Route::middleware('plan.feature:inventory')->group(function () {
        Route::apiResource('ingredients', IngredientController::class);
        Route::post('/ingredients/{ingredient}/movement', [InventoryController::class, 'addMovement']);
        Route::get('/inventory/alerts',                   [InventoryController::class, 'lowStockAlerts']);
        Route::get('/inventory/movements',                [InventoryController::class, 'movements']);
        Route::get('/inventory/waste',                    [InventoryController::class, 'wasteSummary']);
        Route::get('/inventory/purchases',                [InventoryController::class, 'suggestedPurchases']);
        Route::get('/inventory/margins',                  [InventoryController::class, 'margins']);
        Route::get('/inventory/expiring',                 [InventoryController::class, 'expiring']);
        Route::post('/inventory/batches/{batch}/discard', [InventoryController::class, 'discardBatch']);
        Route::post('/products/{product}/waste',          [InventoryController::class, 'wasteProduct']);

        // Receta del producto: sin ella no hay nada que descontar al cerrar.
        Route::get('/products/{product}/ingredients', [ProductIngredientController::class, 'index']);
        Route::put('/products/{product}/ingredients', [ProductIngredientController::class, 'sync']);
    });

    // Clientes
    Route::apiResource('customers', CustomerController::class);

    // Pagos
    Route::get('/payments',  [PaymentController::class, 'index']);
    Route::post('/payments', [PaymentController::class, 'store']);
    // Una mesa con varios comensales acumula varios pedidos; cobrarlos de uno
    // en uno obligaba a la caja a cuadrar el total a mano.
    Route::post('/payments/table/{table}', [PaymentController::class, 'storeForTable']);

    // Caja: turnos con cierre ciego. La cocina y los meseros no cuadran caja.
    Route::middleware('role:admin,cashier')->group(function () {
        Route::get('/shifts/current',       [ShiftController::class, 'current']);
        Route::post('/shifts',              [ShiftController::class, 'open']);
        Route::post('/shifts/{shift}/close', [ShiftController::class, 'close']);
    });
    Route::get('/shifts', [ShiftController::class, 'index'])->middleware('role:admin');

    // Reportes
    Route::middleware('plan.feature:reports')->group(function () {
        Route::get('/reports/daily',    [ReportController::class, 'daily']);
        Route::get('/reports/products', [ReportController::class, 'topProducts']);
        Route::get('/reports/summary',  [ReportController::class, 'summary']);
    });

    // Módulo financiero — los costos fijos alimentan el punto de equilibrio,
    // así que van bajo la misma función de plan.
    Route::middleware('plan.feature:financials')->group(function () {
        Route::get('/financial/breakeven',  [FinancialController::class, 'breakeven']);
        Route::get('/financial/projection', [FinancialController::class, 'projection']);
        Route::get('/financial/dashboard',  [FinancialController::class, 'dashboard']);
        Route::put('/financial/goals',      [FinancialController::class, 'updateGoals']);
        Route::apiResource('fixed-costs', FixedCostController::class);
    });

    // Configuración del restaurante
    Route::get('/settings', [SettingsController::class, 'index']);
    Route::put('/settings', [SettingsController::class, 'update']);

    // Solo admin
    Route::middleware('role:admin')->group(function () {
        // Estado del plan y pagos. El cobro es manual: se pide un plan y el
        // administrador de la plataforma lo activa al recibir el pago.
        Route::get('/subscription', [SubscriptionController::class, 'show']);
        Route::post('/plan-requests', [PlanRequestController::class, 'store']);
        Route::delete('/plan-requests/{planRequest}', [PlanRequestController::class, 'destroy']);

        Route::apiResource('users', UserController::class);
        Route::apiResource('zones', ZoneController::class);

        // Carta desde foto (solo Pro): leer devuelve un borrador, guardar lo crea.
        Route::middleware('plan.feature:menu_import')->group(function () {
            Route::get('/menu-import', [CartaFotoController::class, 'show']);
            Route::post('/menu-import/read', [CartaFotoController::class, 'read'])
                ->middleware('throttle:6,1,carta-foto');
            Route::post('/menu-import', [CartaFotoController::class, 'store']);
        });
    });
});
