<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Elige una contraseña nueva</title>
</head>
<body style="margin:0;padding:0;background:#f7f3ea;font-family:Arial,Helvetica,sans-serif;color:#1c2421;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f3ea;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:#1F3A32;padding:20px 28px;color:#f7f3ea;font-size:20px;font-weight:bold;letter-spacing:0.5px;">
              Talva
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 16px;font-size:16px;">Hola, {{ $nombre }}.</p>
              <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">
                Alguien pidió cambiar la contraseña de tu cuenta. Si fuiste tú, usa el botón
                @if (count($enlaces) > 1) del restaurante que quieras recuperar @endif
                para elegir una nueva.
              </p>

              @foreach ($enlaces as $e)
                @if (count($enlaces) > 1)
                  <p style="margin:0 0 8px;font-size:14px;font-weight:bold;">{{ $e['restaurante'] }}</p>
                @endif
                <p style="margin:0 0 20px;">
                  <a href="{{ $e['enlace'] }}"
                     style="display:inline-block;background:#1F3A32;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 22px;border-radius:12px;">
                    Elegir contraseña nueva
                  </a>
                </p>
              @endforeach

              <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#55605b;">
                El enlace vale {{ $minutos }} minutos y sirve una sola vez.
              </p>
              <p style="margin:0;font-size:13px;line-height:1.5;color:#55605b;">
                Si no lo pediste, ignora este correo: tu contraseña sigue igual.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
