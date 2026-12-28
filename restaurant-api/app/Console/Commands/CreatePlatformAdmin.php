<?php

namespace App\Console\Commands;

use App\Models\PlatformAdmin;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;

/**
 * La única forma de crear (o recuperar) una cuenta del panel de la plataforma.
 * No hay registro por API a propósito: esa puerta abre todos los clientes.
 */
class CreatePlatformAdmin extends Command
{
    protected $signature = 'platform:admin
        {email : correo con el que entrará}
        {--name= : nombre a mostrar}
        {--password= : contraseña; si no se da, se pregunta sin mostrarla}';

    protected $description = 'Crea un administrador de la plataforma, o le cambia la contraseña si ya existe';

    public function handle(): int
    {
        $email    = $this->argument('email');
        $password = $this->option('password') ?: $this->secret('Contraseña (mínimo 10 caracteres)');

        $validacion = Validator::make(
            ['email' => $email, 'password' => $password],
            ['email' => 'required|email|max:150', 'password' => 'required|string|min:10'],
        );

        if ($validacion->fails()) {
            foreach ($validacion->errors()->all() as $error) {
                $this->error($error);
            }

            return self::FAILURE;
        }

        $admin = PlatformAdmin::firstOrNew(['email' => $email]);
        $nuevo = !$admin->exists;

        $admin->fill([
            'name'      => $this->option('name') ?: ($admin->name ?: 'Administrador'),
            'password'  => $password,
            'is_active' => true,
        ])->save();

        $this->info($nuevo
            ? "Administrador {$email} creado. Entra en /plataforma/entrar."
            : "Contraseña de {$email} actualizada.");

        return self::SUCCESS;
    }
}
