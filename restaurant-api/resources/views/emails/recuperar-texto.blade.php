Hola, {{ $nombre }}.

Alguien pidió cambiar la contraseña de tu cuenta de Talva. Si fuiste tú, abre este enlace para elegir una nueva:

@foreach ($enlaces as $e)
@if (count($enlaces) > 1){{ $e['restaurante'] }}: @endif{{ $e['enlace'] }}

@endforeach
El enlace vale {{ $minutos }} minutos y sirve una sola vez.

Si no lo pediste, ignora este correo: tu contraseña sigue igual.
