<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * El correo con los enlaces para elegir una contraseña nueva.
 *
 * Lleva un enlace por restaurante: el mismo correo puede administrar varios, y
 * cada cuenta tiene su contraseña.
 */
class RecuperarContrasena extends Mailable
{
    use Queueable, SerializesModels;

    /**
     * @param array<int, array{restaurante: string, enlace: string}> $enlaces
     */
    public function __construct(
        public readonly string $nombre,
        public readonly array $enlaces,
        public readonly int $minutos,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Elige una contraseña nueva para Talva');
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.recuperar',
            text: 'emails.recuperar-texto',
        );
    }
}
