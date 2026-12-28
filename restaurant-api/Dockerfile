# Una sola imagen para los cuatro procesos del backend: la API, Reverb, la cola
# y el cron. Cambia solo el comando (ver docker-compose.yml en la raíz).

FROM composer:2 AS vendor
WORKDIR /app
COPY composer.json composer.lock ./
# Sin scripts: package:discover necesita el código, que aún no está copiado.
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --ignore-platform-reqs
COPY . .
RUN composer dump-autoload --optimize --no-dev --no-scripts

FROM dunglas/frankenphp:1-php8.3

# pdo_mysql para la base, gd para intervention/image, pcntl para que
# queue:work y reverb:start paren limpio al redesplegar.
RUN install-php-extensions pdo_mysql gd pcntl bcmath intl zip opcache

WORKDIR /app
COPY --from=vendor /app /app
COPY docker/php.ini /usr/local/etc/php/conf.d/zz-app.ini
COPY docker/entrypoint.sh /usr/local/bin/entrypoint

RUN chmod +x /usr/local/bin/entrypoint \
    && php artisan package:discover --ansi \
    && mkdir -p storage/framework/cache storage/framework/sessions storage/framework/views storage/logs bootstrap/cache

EXPOSE 8000
ENTRYPOINT ["entrypoint"]
CMD ["frankenphp", "php-server", "--root", "public/", "--listen", ":8000"]
