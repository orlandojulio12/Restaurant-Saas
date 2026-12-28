#!/bin/sh
set -e

# Los cuatro contenedores comparten imagen. Solo el de la API (RUN_MIGRATIONS=true)
# migra y siembra: si lo hicieran todos a la vez, competirían por las mismas tablas.

mkdir -p storage/framework/cache storage/framework/sessions storage/framework/views storage/logs storage/app/public

php artisan storage:link --force >/dev/null 2>&1 || true
php artisan config:cache
php artisan route:cache
php artisan event:cache

if [ "$RUN_MIGRATIONS" = "true" ]; then
    php artisan migrate --force

    # Los planes se siembran siempre: el seeder solo crea los que faltan, así que
    # un plan nuevo llega al servidor y los precios editados en el panel no se pisan.
    php artisan db:seed --class=PlanSeeder --force

    # La demo arranca con el restaurante sembrado, pero solo la primera vez:
    # sembrar sobre datos reales pisaría usuarios y menú.
    if [ "$SEED_DEMO" = "true" ]; then
        USUARIOS=$(php artisan tinker --execute='echo \App\Models\User::count();' | tail -n 1)
        if [ "$USUARIOS" = "0" ]; then
            echo "Base vacía: sembrando datos de demostración"
            php artisan db:seed --force
        fi
    fi
fi

exec "$@"
