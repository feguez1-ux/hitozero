-- Hito Zero · Marketing (panel /panel/marketing.html)
-- 1) marketing_skills: instrucciones propias (marca y métodos) que sigue el agente. Se editan en el panel.
-- 2) marketing_piezas: publicaciones, reels, campañas y planes, con su estado de revisión y fecha.
-- 3) marketing_config: metas (publicaciones por semana y presupuesto de anuncios).
-- El contenido se crea en Claude y se guarda aquí para revisarlo. Nada de esto publica en
-- Instagram ni gasta en anuncios.

-- 1) Skills ---------------------------------------------------------------------------
create table public.marketing_skills (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  nombre              text not null check (char_length(btrim(nombre)) between 1 and 80),
  descripcion         text not null default '' check (char_length(descripcion) <= 300),
  -- En qué tipos de pedido se usa.
  aplica_a            text[] not null default '{publicacion,reel,campana,plan}'
                      check (aplica_a <@ '{publicacion,reel,campana,plan}'::text[] and cardinality(aplica_a) > 0),
  contenido           text not null check (char_length(btrim(contenido)) between 1 and 12000),
  contenido_original  text check (char_length(contenido_original) <= 12000),  -- para restaurar; null en las creadas en el panel
  activa              boolean not null default true,
  orden               smallint not null default 100
);

comment on table public.marketing_skills is 'Instrucciones propias (marca, métodos) que lee el agente de marketing en cada pedido.';

create trigger marketing_skills_updated_at before update on public.marketing_skills
  for each row execute function public.set_updated_at();

-- 2) Piezas ---------------------------------------------------------------------------
create table public.marketing_piezas (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  tipo            text not null check (tipo in ('publicacion', 'reel', 'campana', 'plan')),
  estado          text not null default 'borrador' check (estado in ('borrador', 'aprobada', 'publicada', 'descartada')),
  titulo          text not null check (char_length(btrim(titulo)) between 1 and 200),
  formato         text not null default '' check (char_length(formato) <= 80),
  pilar           text not null default '' check (char_length(pilar) <= 120),
  objetivo        text not null default '' check (char_length(objetivo) <= 500),
  desarrollo      text not null default '' check (char_length(desarrollo) <= 30000),  -- láminas, guion, campaña o plan
  texto           text not null default '' check (char_length(texto) <= 2200),        -- texto de la publicación (límite de Instagram)
  fecha           date,                                                                 -- publicación o inicio
  comentario      text not null default '' check (char_length(comentario) <= 2000)      -- cambios que Felipe pide a Claude
);

comment on table public.marketing_piezas is 'Propuestas del agente de marketing. Solo se usan cuando Felipe las aprueba.';

create index marketing_piezas_fecha_idx on public.marketing_piezas (fecha);

create trigger marketing_piezas_updated_at before update on public.marketing_piezas
  for each row execute function public.set_updated_at();

-- 3) Metas --------------------------------------------------------------------
create table public.marketing_config (
  id                        smallint primary key default 1 check (id = 1),
  publicaciones_semana      smallint check (publicaciones_semana between 1 and 21),
  presupuesto_anuncios_clp  numeric(12, 0) check (presupuesto_anuncios_clp >= 0),
  updated_at                timestamptz not null default now()
);

comment on table public.marketing_config is 'Metas de marketing. Null = por definir.';

insert into public.marketing_config (id) values (1);

create trigger marketing_config_updated_at before update on public.marketing_config
  for each row execute function public.set_updated_at();

-- Seguridad: solo administradores --------------------------------------------------------
alter table public.marketing_skills enable row level security;
alter table public.marketing_piezas enable row level security;
alter table public.marketing_config enable row level security;

create policy marketing_skills_admin on public.marketing_skills
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy marketing_piezas_admin on public.marketing_piezas
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy marketing_config_admin on public.marketing_config
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

revoke all on public.marketing_skills, public.marketing_piezas, public.marketing_config from anon, authenticated;
grant select, insert, update, delete on public.marketing_skills, public.marketing_piezas to authenticated;
grant select, update on public.marketing_config to authenticated;

-- Skills iniciales -----------------------------------------------------------------------
-- "Marca Hito Zero" sale del sitio hitozero.cl y de las decisiones de Felipe.
-- Los métodos son una adaptación al español, a Instagram y a Hito Zero del plugin "Marketing"
-- de Anthropic (github.com/anthropics/knowledge-work-plugins), licencia Apache 2.0:
-- ver licencias/plugin-marketing-anthropic.txt. Textos modificados respecto del original.
insert into public.marketing_skills (nombre, descripcion, aplica_a, orden, contenido) values
('Marca Hito Zero', 'Quiénes somos, a quién le hablamos, pilares, tono y límites. Se usa siempre.',
 '{publicacion,reel,campana,plan}', 10,
$skill$# Propuesta de valor
Hito Zero ayuda a las empresas a vender más y operar mejor con sistemas a la medida e inteligencia artificial. No vende software de catálogo: primero entiende cómo trabaja la empresa y después construye solo lo que aporta valor.
Puerta de entrada: diagnóstico gratuito y sin compromiso, con la presentación de la solución antes de decidir.
Diferencia: venimos del negocio. Más de 15 años de experiencia comercial en banca, factoring, servicios financieros y equipos de venta.

# A quién le hablamos
- Dueños y gerentes de pymes y medianas empresas en Chile con equipo comercial o procesos manuales.
- Gerentes comerciales que no ven con claridad cómo va su equipo.
- Rubros: factoring y servicios financieros, automotriz y comercio, salud y laboratorios, comercialización, restaurantes y empresas con inventario.
Dolores: clientes que nadie responde a tiempo, prospectos perdidos entre planillas y chats, tareas manuales, redes que no generan clientes, clientes que compraron una vez y no volvieron.

# Pilares de contenido
1. Dolor y diagnóstico: situaciones cotidianas que cuestan ventas y cómo detectarlas.
2. Educar: ideas prácticas de ventas, seguimiento, control e IA que se pueden aplicar hoy.
3. Cómo trabajamos: el paso a paso, el diagnóstico gratuito y qué construimos.
4. Confianza: experiencia, principios, seguridad y confidencialidad.

# Tono
Profesional, cercano y claro. Español de Chile neutro, tuteo. Frases cortas y ejemplos concretos del día a día de una empresa. Sin tecnicismos: si aparece uno, se explica. Sin exageraciones ni frases de moda.
Máximo 2 emojis por texto, y solo si aportan.

# Límites
- No inventar clientes, testimonios, casos, cifras ni resultados. Un ejemplo hipotético se presenta como ejemplo.
- No prometer porcentajes ni montos, no publicar precios ni plazos.
- No nombrar personas del equipo: "nuestro equipo" o "nuestros expertos".
- No presentar a Hito Zero como asesor financiero ni ofrecer créditos o inversiones.
- No criticar a competidores por su nombre.

# Identidad visual
Azul marino #061443, azul #0055FF y celeste #00DFF5 sobre fondos blancos o muy claros. Títulos en Montserrat, textos en Inter. Estilo limpio, con espacio y una idea por lámina.

# Llamado a la acción
Uno solo por pieza, según su objetivo:
- Dar a conocer la cuenta: seguir a @hitozero_ia, compartir, guardar o comentar.
- Generar clientes: agendar el diagnóstico gratuito, por mensaje directo, por WhatsApp o en hitozero.cl.$skill$),

('Publicaciones de Instagram', 'Cómo se arma un carrusel o una imagen con su texto.',
 '{publicacion}', 20,
$skill$# Estructura
1. Gancho en la primera línea y en la primera lámina: una pregunta, un escenario reconocible o una afirmación que contradiga una creencia. Se debe entender sin abrir el texto completo.
2. Desarrollo: una sola idea, con 2 a 4 puntos concretos.
3. Cierre con un único llamado a la acción.

# Formato
- Carrusel (5 a 7 láminas) para educar o explicar pasos. Imagen única para una idea fuerte.
- Láminas verticales 4:5 (1080 x 1350). Título de lámina: hasta 8 palabras. Texto de lámina: hasta 25 palabras.
- Texto de la publicación: 400 a 900 caracteres, con saltos de línea.
- 3 a 5 hashtags específicos al final (rubro, tema, Chile). Nada de hashtags genéricos masivos.

# Desarrollo que debes entregar
Para cada lámina: título, texto e indicación visual breve (qué se ve, sin personas reales identificables ni logos de terceros). Al final, un texto alternativo para accesibilidad.

# Revisión antes de entregar
¿Un dueño de pyme se reconoce en la primera línea? ¿Se aprende algo aunque no contrate? ¿Hay un solo llamado a la acción? ¿Todo lo afirmado es verificable?$skill$),

('Guiones de reels', 'Cómo se escribe un guion de 15 a 40 segundos fácil de grabar.',
 '{reel}', 30,
$skill$# Estructura
- Segundos 0 a 3: gancho hablado y en pantalla. Parte directo en el problema, sin saludo ni presentación.
- Desarrollo: 2 o 3 ideas, cada una en una toma distinta.
- Cierre: qué hacer ahora, con un único llamado a la acción.

# Formato
- Duración total de 15 a 40 segundos, vertical 9:16.
- Cerca de 2,5 palabras habladas por segundo: verifica que el guion quepa en la duración.
- Se debe entender sin sonido: cada escena lleva texto en pantalla de hasta 8 palabras.
- Grabable con un celular: una persona hablando a cámara, la pantalla de un sistema con datos ficticios, o manos trabajando. Ofrece una alternativa sin mostrar la cara.

# Desarrollo que debes entregar
Escena por escena: segundos, qué se ve, texto en pantalla y voz. Después: idea de portada y sugerencia de audio (tipo de música, no una canción específica, por derechos de autor).
El texto de la publicación es breve: 150 a 400 caracteres más 3 a 5 hashtags.$skill$),

('Campañas', 'Cómo se propone una campaña: objetivo, público, mensaje, canal y medición.',
 '{campana}', 40,
$skill$# Marco: objetivo, público, mensaje, canal y medición
1. Objetivo: uno solo, medible y con plazo. Puede ser dar a conocer la cuenta y sumar seguidores del público correcto, o agendar diagnósticos, que es el resultado de negocio. No garantices cifras.
2. Público: cargo, tipo de empresa, zona y dolor principal. En qué etapa está: no conoce el problema, busca soluciones o está listo para conversar.
3. Mensaje: idea central en una frase y 3 mensajes de apoyo. Por qué me importa, cuál es la solución, por qué Hito Zero, qué hago ahora.
4. Canal: Instagram orgánico primero. Anuncios solo si ya hay contenido publicado que respalde el perfil.
5. Medición: un indicador principal y hasta 3 secundarios, y de dónde sale cada dato (panel de Hito Zero, estadísticas de Instagram, administrador de anuncios).

# Desarrollo que debes entregar
Resumen, objetivo, público, mensajes, piezas necesarias con prioridad, calendario por semana, presupuesto, medición, riesgos y próximos pasos.

# Presupuesto y anuncios
- Es una propuesta: ninguna campaña se lanza ni se gasta sin la aprobación explícita de Felipe.
- Si no hay presupuesto definido, propón la versión sin anuncios y además una prueba pequeña en pesos chilenos, y di que el monto es un supuesto por validar.
- No inventes costos por resultado: di que se conocerán con la prueba y qué se hará según lo que muestre.
- Meta tiene reglas especiales para anuncios de servicios financieros: los anuncios hablan de sistemas y procesos, no de créditos ni financiamiento.
- Indica qué debe estar listo antes (por ejemplo, el método de pago de la cuenta de anuncios).$skill$),

('Plan de marketing', 'Cómo se construye el plan de 90 días de Hito Zero.',
 '{plan}', 50,
$skill$# Principio
Un plan que una sola persona pueda cumplir con apoyo del agente. Menos acciones, bien hechas y medidas.

# Desarrollo que debes entregar
1. Punto de partida: qué se sabe y qué falta saber. Los supuestos se marcan como supuestos.
2. Objetivos de 90 días: dar a conocer la cuenta y sumar seguidores del público correcto, y convertir esa atención en diagnósticos agendados. Metas por mes. Las metas numéricas son propuestas por validar.
3. Público prioritario: elige 1 o 2 segmentos para comenzar y explica por qué.
4. Posicionamiento y mensajes: idea central y mensaje por segmento.
5. Pilares de contenido con el porcentaje de publicaciones de cada uno.
6. Ritmo semanal en Instagram: qué días, qué formato y qué pilar.
7. Calendario de las primeras 4 semanas, publicación por publicación.
8. Campañas sugeridas: 2 o 3, en orden.
9. Medición: indicadores, de dónde salen y una revisión semanal de 15 minutos.
10. Riesgos y próximos 5 pasos.

# Criterios
- Para crecer: reels para quienes no conocen la cuenta, colaboraciones con otras cuentas y contenido para guardar y compartir. Nunca comprar seguidores.
- Deja libre cerca del 20% del calendario para temas de actualidad.
- Reutiliza: un carrusel puede convertirse en un reel y en historias.
- Primero 9 a 12 publicaciones que den respaldo al perfil, después anuncios.$skill$);

update public.marketing_skills set contenido_original = contenido;
