import Link from "next/link";
import type { Metadata } from "next";
import "./privacy.scss";

export const metadata: Metadata = { title: "Privacidad | RápidaMente" };

export default function PrivacyPage() {
  return (
    <main className="privacy-page">
      <Link href="/" className="privacy-page__back">← Volver a RápidaMente</Link>
      <h1>Política de privacidad de RápidaMente</h1>
      <p>Esta página explica qué información utiliza RápidaMente para que puedas jugar, guardar tus resultados e iniciar sesión.</p>
      <h2>Información que usamos</h2>
      <p>Cuando elegís un nombre para jugar, guardamos ese nombre, tus puntajes, las fechas y el historial de partidas. El nombre y los puntos pueden aparecer en el ranking público.</p>
      <p>Si iniciás sesión con Google, Google nos proporciona el identificador de tu cuenta y datos básicos del perfil, como tu nombre, dirección de correo electrónico y, cuando está disponible, tu foto. Usamos el correo verificado para vincular tu cuenta con tus resultados y recuperar un perfil existente. RápidaMente no recibe tu contraseña de Google.</p>
      <p>Para mantener la sesión y el funcionamiento del juego usamos cookies y almacenamiento local del navegador. Nuestros proveedores también pueden procesar datos técnicos de las solicitudes, como la dirección IP y registros de errores, para operar y proteger el servicio.</p>
      <h2>Uso y servicios</h2>
      <p>Usamos la información para autenticarte, conservar tus partidas, mostrar el ranking y mantener el juego. Google presta el servicio de inicio de sesión; Vercel aloja la aplicación y Amazon Web Services almacena sus datos. Cuando estén configurados, Google Analytics y Sentry pueden procesar datos de uso o errores para ayudarnos a entender y mantener el servicio.</p>
      <p>Los datos de cuenta y de juego se conservan para prestar el servicio y pueden formar parte de copias de seguridad y archivos de migración. Podés solicitar información, corrección o eliminación de tus datos escribiendo a <a href="mailto:fenomartin6@gmail.com">fenomartin6@gmail.com</a>.</p>
      <h2>Cambios y contacto</h2>
      <p>Podemos actualizar esta página cuando cambie el funcionamiento de RápidaMente. Para consultas sobre privacidad o tu cuenta, escribí a <a href="mailto:fenomartin6@gmail.com">fenomartin6@gmail.com</a>.</p>
    </main>
  );
}
