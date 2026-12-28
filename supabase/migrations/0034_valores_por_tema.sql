-- Hito Zero · Segunda valorización del cotizador, por temas y subtemas.
-- Propuesta de Claude: todo queda "por aprobar". Cambia el catálogo, no las propuestas guardadas, que llevan su propia copia.
insert into public.cotizador_items (id, tipo, orden, datos) values ('correos-plantillas', 'servicio', 50, '{"grupo":"crm","nombre":"Correos y plantillas","resumen":"Correos con la marca de la empresa, enviados desde la ficha de cada cliente.","incluye":["Plantillas con la marca, editables","Envío desde la ficha del cliente","Correos automáticos según la etapa","Registro de enviados y abiertos"],"sirve":"Para responder igual de bien siempre, sin redactar cada correo desde cero.","depende":"Cuántas plantillas se necesitan y qué correo usa hoy la empresa.","requiere":["crm","base-tecnica"]}'::jsonb) on conflict (id) do nothing;

-- Servicios: inicial, mensual, días, horas, mínimos, costos, valor de hacerlo desde cero, por qué y mercado (t: tipo, i: inicial, m: mensual, f: fuentes).
with fuentes(n, nombre, url, fecha) as (values
(1, 'Apollo.TI, lista de precios', 'https://apolloti.cl/precios', '2026-12-24'),
(2, 'YourDevs', 'https://www.yourdevs.cl/blog/cuanto-cuesta-implementar-ia-chile-2026/', '2026-05-14'),
(3, 'Zentro Software', 'https://www.zentrosoftware.cl/precios', '2026-12-28'),
(4, 'Revenue Hub Latam', 'https://www.revenuehublatam.com/servicios/implementacion-hubspot', '2026-12-28'),
(5, 'UPG, lista de precios', 'https://www.upg.cl/precios/', '2026-12-28'),
(6, 'IA Experta, talleres', 'https://iaexperta.cl/charlas-y-talleres/', '2026-09-28'),
(7, 'LX3', 'https://www.lx3.ai/es/precio/crm', '2026-12-28'),
(8, 'HojaCero, CRM y pedidos', 'https://www.hojacero.cl/blog/crm-gestion-de-pedidos-a-medida-pyme-chile', '2026-12-27'),
(9, 'NetGenius', 'https://netgenius.cl/blog/cuanto-cuesta-software-a-la-medida-chile/', '2026-06-15'),
(10, 'Apollo.TI, CRM a medida', 'https://apolloti.cl/blog/crm-comprar-vs-a-medida', '2026-12-24'),
(11, 'Crea TI', 'https://crea-ti.com/blog/cuanto-cuesta-desarrollo-software-chile', '2026-07-20'),
(12, 'MTDM, precios de CRM', 'https://mtdmcompany.com/hubspot-vs-salesforce-pipedrive-zoho-kommo/', '2026-11-17'),
(13, 'Plotting', 'https://plotting.cl/', '2026-12-28'),
(14, 'Wolftech', 'https://www.wolftech.cl/software/sistema-cotizaciones', '2026-12-28'),
(15, 'Estudio Brief, automatizaciones', 'https://www.estudiobrief.cl/blog/n8n-automatizar-pyme-chile/', '2026-06-21'),
(16, 'La Ola Studio', 'https://laolastudio.cl/producto/set-up-de-meta/', '2026-12-28'),
(17, 'TechDojo', 'https://techdojo.cl/blog/cuanto-cuesta-un-ecommerce-en-chile-2026', '2026-11-28'),
(18, 'HojaCero, agentes de WhatsApp', 'https://www.hojacero.cl/blog/cuanto-cuesta-agente-ia-whatsapp-chile', '2026-12-19'),
(19, 'JLB Systems', 'https://www.jlbsystems.cl/soluciones/agentes-whatsapp', '2026-12-28'),
(20, 'nlace', 'https://www.nlace.com/agentes', '2026-12-28'),
(21, 'UPG, agentes de WhatsApp', 'https://www.upg.cl/blog/cuanto-cuesta-chatbot-ia-whatsapp-chile/', '2026-07-20'),
(22, 'HojaCero, sistemas a medida', 'https://www.hojacero.cl/blog/cuanto-cuesta-software-a-medida-chile', '2026-12-27'),
(23, 'Codelan', 'https://codelan.cl/blog/cuanto-cuesta-software-medida-chile/', '2026-04-25'),
(24, 'Gánico', 'https://ganico.cl/creacion-perfil-google-my-business', '2026-12-28'),
(25, 'ARC Tourism', 'https://arctourism.cl/producto/integracion-facebook/', '2026-12-28'),
(26, 'Estudio Brief, marca', 'https://www.estudiobrief.cl/blog/branding-chile-identidad-corporativa-2026/', '2026-06-09'),
(27, 'Servi Marketing', 'https://servimarketing.cl/articulos/precios-community-manager-chile/', '2026-11-06'),
(28, 'Vitria, tarifas de LaGencia', 'https://vitria.cl/blog/cuanto-cuesta-contratar-agencia-marketing-chile', '2026-12-08'),
(29, 'Somos Magma', 'https://somosmagma.cl/producto/grabacion-y-edicion-de-4-reels/', '2026-12-28'),
(30, 'Forrate, Meta Ads', 'https://forrate.cl/servicios/meta-ads-chile', '2026-12-28'),
(31, 'Strixsoft', 'https://www.strixsoft.com/blog/cuanto-cuesta-desarrollo-software-chile', '2026-02-12'),
(32, 'HDTI', 'https://hdti.cl/blog/costo-software-medida-chile/', '2026-10-08'),
(33, 'Softdigital', 'https://softdigital.cl/blog/cuanto-cuesta-software-a-medida-chile/', '2026-08-16'),
(34, 'HojaCero, tiendas en línea', 'https://www.hojacero.cl/blog/cuanto-cuesta-tienda-online-chile', '2026-12-19'),
(35, 'Apollo.TI, tienda a medida', 'https://apolloti.cl/blog/ecommerce-estandar-vs-a-medida', '2026-09-26'),
(36, 'Siete y Media', 'https://sieteymedia.cl/apps-para-empresas/software-control-inventario-bodega/', '2026-12-28')
), s(id, inicial, mensual, dias, horas, pi, pm, ci, cm, cero, por_que, m) as (values
('levantamiento', 790000, 0, 8, 16, 560000, 0, 480000, 0, 1500000, 'Apollo.TI cobra 20 UF por su diagnóstico y lo descuenta si contratan.', '{"t":"directo","i":[800000,2500000],"m":null,"f":[1,2,3,4]}'),
('base-tecnica', 690000, 0, 5, 12, 460000, 0, 398255, 0, 2500000, 'Nadie lo publica aparte: va dentro del precio del sistema.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('capacitacion', 490000, 0, 4, 12, 420000, 0, 360000, 0, 1000000, 'UPG cobra 8 a 12 UF por capacitar en su propio sistema.', '{"t":"parecido","i":[333000,500000],"m":null,"f":[5,6]}'),
('crm-propio', 1690000, 0, 12, 24, 830000, 0, 720000, 0, 8120000, 'Los tres pisos publicados son $1.490.000, $2.000.000 y $3.000.000. Apollo.TI parte en 300 UF.', '{"t":"directo","i":[1490000,25000000],"m":null,"f":[7,8,9,10]}'),
('crm-comercial', 1290000, 0, 12, 26, 900000, 0, 780000, 0, 1620000, 'El mensual es la licencia por usuario, que paga el cliente.', '{"t":"directo","i":[500000,2500000],"m":[14200,101500],"f":[11,12,4]}'),
('planilla-google', 250000, 0, 4, 7, 250000, 0, 210000, 0, 750000, 'Es el tope de la única referencia.', '{"t":"parecido","i":[125000,250000],"m":null,"f":[13]}'),
('carga-datos', 290000, 0, 3, 8, 280000, 0, 240000, 0, 870000, 'Hasta 1.000 registros.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('tablero', 790000, 0, 6, 14, 490000, 0, 420000, 0, 2250000, 'El mínimo es un tablero en planilla. Zentro parte en $1.800.000.', '{"t":"directo","i":[125000,1800000],"m":null,"f":[13,3]}'),
('cotizaciones-online', 890000, 0, 6, 14, 490000, 0, 420000, 0, 3750000, 'Precio de un sistema de cotizaciones ya hecho.', '{"t":"directo","i":[699990,1490000],"m":null,"f":[14]}'),
('clientes-cobros', 790000, 0, 6, 14, 490000, 0, 420000, 0, 3500000, 'Se comercializa dentro de un sistema mayor.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('avisos-tareas', 490000, 0, 4, 8, 280000, 0, 240000, 0, 2000000, 'La referencia es por automatizaciones hechas desde cero.', '{"t":"parecido","i":[400000,1880000],"m":null,"f":[15,1]}'),
('whatsapp-numero', 490000, 0, 6, 10, 350000, 0, 300000, 0, 2500000, 'El mínimo es solo la instalación. El máximo es integrarlo a un sistema.', '{"t":"parecido","i":[140000,1000000],"m":null,"f":[5,16,17]}'),
('agente-whatsapp', 1690000, 150000, 15, 28, 1000000, 70000, 869000, 59000, 6870000, 'HojaCero cobra desde $2.200.000 si va conectado a un sistema, Apollo.TI desde 150 UF y UPG entre $4 y $9 millones con agenda.', '{"t":"directo","i":[300000,9000000],"m":[79990,583000],"f":[18,19,20,1,21]}'),
('agenda', 390000, 0, 4, 8, 280000, 0, 240000, 0, 2250000, 'En el mercado viene dentro del agente.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('recordatorios', 190000, 0, 2, 4, 140000, 0, 120000, 0, 1000000, 'En el mercado viene dentro del agente.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('web-una-pagina', 490000, 60000, 8, 12, 420000, 35000, 360000, 27081, 1750000, 'Zentro parte en $450.000. El mensual no se cobra si hay plan.', '{"t":"directo","i":[50000,1500000],"m":null,"f":[22,3,11]}'),
('web-corporativa', 1190000, 60000, 15, 28, 970000, 35000, 840000, 27081, 4370000, 'Zentro parte en $1.200.000. El mensual no se cobra si hay plan.', '{"t":"directo","i":[400000,6000000],"m":null,"f":[22,3,23]}'),
('dominio-correo', 150000, 0, 2, 4, 140000, 0, 120000, 0, 310000, 'El dominio y Google Workspace los paga el cliente.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('perfiles-redes', 210000, 0, 5, 5, 180000, 0, 150000, 0, 500000, 'Es la suma de los dos servicios publicados.', '{"t":"directo","i":[90000,210000],"m":null,"f":[24,16]}'),
('conexion-redes', 290000, 0, 4, 6, 210000, 0, 180000, 0, 1500000, 'La referencia solo conecta la cuenta; aquí además se publica y se mide.', '{"t":"parecido","i":[90000,120000],"m":null,"f":[25,16]}'),
('estrategia-grafica', 790000, 0, 10, 18, 630000, 0, 540000, 0, 1500000, 'Es el tope de la referencia.', '{"t":"parecido","i":[400000,800000],"m":null,"f":[26]}'),
('agente-marketing', 690000, 120000, 8, 12, 420000, 55000, 360000, 45000, 5620000, 'No encontré uno equivalente con precio.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('contenido-12', 0, 390000, 10, 0, 0, 280000, 0, 240000, 0, 'Cerca de la mitad del rango.', '{"t":"directo","i":null,"m":[99000,800000],"f":[27,28]}'),
('reel', 85000, 0, 5, 2, 70000, 0, 60000, 0, 190000, 'La referencia es un pack de cuatro.', '{"t":"parecido","i":[62500,62500],"m":null,"f":[29]}'),
('campanas', 190000, 290000, 5, 5, 180000, 175000, 150000, 150000, 370000, 'No ofrecer hasta tener una campaña propia.', '{"t":"directo","i":null,"m":[100000,825000],"f":[30,28]}'),
('integracion', 1690000, 50000, 18, 32, 1110000, 20000, 960000, 15000, 3750000, 'Precio de partida: depende del otro sistema.', '{"t":"directo","i":[600000,8000000],"m":null,"f":[3,9,10,31]}'),
('funcion-hora', 60000, 0, 1, 1, 40000, 0, 30000, 0, 60000, 'Hora publicada, de $35.000 a 4 UF.', '{"t":"directo","i":[35000,166600],"m":null,"f":[17,11,31,32]}'),
('funcion-modulo', 1490000, 0, 15, 28, 970000, 0, 840000, 0, 2810000, 'Precio de partida.', '{"t":"directo","i":[990000,2500000],"m":null,"f":[33]}'),
('taller-ia', 450000, 0, 5, 10, 350000, 0, 300000, 0, 750000, 'Mismo precio que la referencia.', '{"t":"directo","i":[450000,450000],"m":null,"f":[6]}'),
('contratos-firma', 690000, 0, 6, 16, 560000, 0, 480000, 0, 2000000, 'Las plantillas existen; falta conectar la firma.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('tienda-online', 2290000, 0, 20, 48, 1660000, 0, 1440000, 0, 6870000, 'Las referencias incluyen pago y administrador. Los tres servicios juntos suman $4.070.000; Zentro parte en $2.800.000.', '{"t":"directo","i":[800000,25000000],"m":null,"f":[34,17,3,35]}'),
('pago-en-linea', 990000, 0, 8, 22, 760000, 0, 660000, 0, 2500000, 'En el mercado viene dentro de la tienda.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('productos-admin', 790000, 0, 8, 18, 630000, 0, 540000, 0, 2500000, 'En el mercado viene dentro de la tienda.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('traslado-tienda', 490000, 0, 5, 12, 420000, 0, 360000, 0, 1250000, 'La referencia es trasladar cuidando la posición en Google.', '{"t":"parecido","i":[400000,1500000],"m":null,"f":[17]}'),
('stock-bodegas', 1890000, 0, 18, 40, 1380000, 0, 1200000, 0, 4370000, 'Los dos son precios de partida. Vamos bajo ellos porque aún no hay uno propio funcionando.', '{"t":"directo","i":[2500000,2800000],"m":null,"f":[36,3]}'),
('pedidos-despacho', 1690000, 0, 16, 36, 1250000, 0, 1080000, 0, 3750000, 'HojaCero, desde, por CRM con pedidos.', '{"t":"parecido","i":[2000000,2000000],"m":null,"f":[8]}'),
('compras-proveedores', 1090000, 0, 10, 24, 830000, 0, 720000, 0, 2500000, 'No hay precio aparte.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('canal-empresas', 1190000, 0, 12, 26, 900000, 0, 780000, 0, 2810000, 'TechDojo parte en $5.000.000 por una tienda para empresas completa.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('asistente-manuales', 2890000, 90000, 20, 50, 1730000, 70000, 1500000, 59000, 5620000, 'Apollo.TI parte en 120 UF. Hito Zero no lo ha construido.', '{"t":"directo","i":[4000000,12000000],"m":null,"f":[1,2]}'),
('usuarios-permisos', 790000, 0, 6, 20, 690000, 0, 600000, 0, 2250000, 'Hoy todos los usuarios ven todo. Hay que construirlo.', '{"t":"estimacion","i":null,"m":null,"f":[]}'),
('correos-plantillas', 690000, 0, 6, 14, 490000, 0, 420000, 0, 3000000, 'El mínimo es conectar un programa de correos.', '{"t":"parecido","i":[150000,1880000],"m":null,"f":[17,1]}')
)
update public.cotizador_items c set aprobado = false, datos = c.datos
  || jsonb_build_object('inicial', s.inicial, 'mensual', s.mensual, 'dias', s.dias, 'horas', s.horas, 'piso_inicial', s.pi, 'piso_mensual', s.pm, 'costo_inicial', s.ci, 'costo_mensual', s.cm, 'desde_cero', s.cero, 'por_que', s.por_que)
  || case when s.id in ('tienda-online', 'integracion', 'funcion-modulo') then '{"desde":true}'::jsonb else '{}'::jsonb end
  || case when s.m is null then '{}'::jsonb else jsonb_build_object('mercado', jsonb_build_object('tipo', s.m::jsonb->'t', 'inicial', s.m::jsonb->'i', 'mensual', s.m::jsonb->'m', 'fuentes',
      (select coalesce(jsonb_agg(jsonb_build_object('nombre', f.nombre, 'url', f.url, 'fecha', f.fecha) order by x.o), '[]'::jsonb) from jsonb_array_elements_text(s.m::jsonb->'f') with ordinality x(v, o) join fuentes f on f.n = x.v::int))) end
from s where c.id = s.id;

-- Tareas: [id, horas, valor] y, si cambia o es nueva, nombre, fase e indispensable (1).
with t(id, lista) as (values
('levantamiento', '[["t1",4,200000],["t2",4,200000],["t3",4,200000],["t4",4,190000],["t5",3.5,210000]]'),
('base-tecnica', '[["t1",2.5,140000],["t2",3.5,210000],["t3",2.5,140000],["t4",1.75,100000],["t5",1.75,100000]]'),
('capacitacion', '[["t1",3.5,150000],["t2",3.5,140000],["t3",2.5,100000],["t4",2.5,100000],["t5",2.5,150000]]'),
('crm-propio', '[["t1",3.25,220000],["t2",3.25,220000],["t3",4.75,320000],["t4",3,220000,"Pipeline: en qué etapa va cada negocio"],["t5",1.5,110000],["t6",1.5,110000],["t7",1.5,110000],["t8",3.5,210000],["t9",3.5,210000],["t10",2.25,160000,"Buscador y filtros de clientes","desarrollo",0],["t11",3,220000,"Notas, llamadas y actividades","desarrollo",0]]'),
('crm-comercial', '[["t1",4.75,230000],["t2",4.75,230000],["t3",11,550000],["t4",2.75,140000],["t5",2.75,140000]]'),
('planilla-google', '[["t1",1.25,50000],["t2",2.75,90000],["t3",1.25,50000],["t4",1.25,50000],["t5",0.5,10000]]'),
('carga-datos', '[["t1",1.25,50000],["t2",3.5,120000],["t3",2,70000],["t4",1.25,50000],["t5",2.5,150000]]'),
('tablero', '[["t1",1.5,80000],["t2",1.5,80000],["t3",2.75,170000],["t4",2.25,130000],["t5",2.25,130000],["t6",1.5,80000],["t7",3.5,210000],["t8",2.25,120000,"Lo que necesita atención hoy","desarrollo",0]]'),
('cotizaciones-online', '[["t1",1.5,100000],["t2",2.75,190000],["t3",2.25,140000],["t4",0.75,50000],["t5",1.5,90000],["t6",1.5,90000,"Revisión y aprobación antes de enviarla","desarrollo",0],["t7",1.5,90000,"Recordatorio de cotización sin respuesta","desarrollo",0],["t8",2.25,140000,"Solicitud de cotización desde la página o el carro","desarrollo",0]]'),
('clientes-cobros', '[["t1",2.25,130000],["t2",4.75,260000],["t3",3.5,200000],["t4",2.25,130000],["t5",1.25,70000]]'),
('avisos-tareas', '[["t1",4,250000],["t2",2,120000],["t3",2,120000]]'),
('whatsapp-numero', '[["t1",3.75,190000,"Cuenta y verificación de la empresa en Meta"],["t2",0.75,30000],["t3",2.5,120000,"Conexión e instalación del número"],["t4",1.75,90000,"Conversaciones dentro del panel"],["t5",1.25,60000]]'),
('agente-whatsapp', '[["t1",4.5,270000],["t2",4.5,270000],["t3",5.75,350000,"Agente con las respuestas de la empresa"],["t4",2.25,130000,"Registro del cliente en el CRM"],["t5",2.25,130000],["t6",4.25,270000],["t7",5,300000],["t8",1.5,90000,"Instalación del botón en la página web","desarrollo",0],["t9",3,180000,"Registro y resumen de cada conversación","desarrollo",0]]'),
('agenda', '[["t1",2,100000,"Horarios libres y reglas de la agenda"],["t2",2,100000,"Derivación a Google Calendar"],["t3",0.75,30000],["t4",0.75,30000],["t5",1,50000,"Registro de la reunión en la ficha","desarrollo",0],["t6",1.5,80000,"Cambiar o cancelar la reunión","desarrollo",0]]'),
('recordatorios', '[["t1",1.5,65000],["t2",0.75,35000],["t3",0.75,35000],["t4",1,55000,"Correo de confirmación de la reunión","desarrollo",0]]'),
('web-una-pagina', '[["t1",1.5,60000],["t2",3,120000],["t3",1.5,60000],["t4",3.75,150000],["t5",0.75,30000],["t6",0.5,20000],["t7",0.75,30000],["t8",0.25,20000],["t9",2,120000],["t10",3.5,210000]]'),
('web-corporativa', '[["t1",3.5,150000],["t2",7,300000],["t3",3.5,150000],["t4",8.75,370000],["t5",1.75,70000],["t6",1,40000],["t7",1.75,70000],["t8",0.75,40000],["t9",6.5,390000],["t10",8,480000]]'),
('dominio-correo', '[["t1",1,40000],["t2",1.5,55000],["t3",1,35000],["t4",0.5,20000]]'),
('perfiles-redes', '[["t1",0.75,30000],["t2",1.25,50000],["t3",1,40000],["t4",0.5,30000],["t5",1.25,50000],["t6",0.25,10000],["t7",2,120000]]'),
('conexion-redes', '[["t1",2,100000],["t2",2,90000],["t3",1,50000],["t4",1,50000]]'),
('estrategia-grafica', '[["t1",2.5,110000],["t2",4,170000],["t3",7.75,340000],["t4",2.5,110000],["t5",1.25,60000],["t6",5,300000]]'),
('agente-marketing', '[["t1",1.25,70000],["t2",2.5,140000],["t3",2.25,140000],["t4",1.75,100000],["t5",3,170000],["t6",1.25,70000]]'),
('reel', '[["t1",0.5,20000],["t2",1.25,55000],["t3",0.25,10000]]'),
('campanas', '[["t1",1.75,65000],["t2",2.5,95000],["t3",0.75,30000]]'),
('integracion', '[["t1",4.75,250000],["t2",4.75,250000],["t3",14.5,760000],["t4",6.5,340000],["t5",1.5,90000],["t6",13,780000]]'),
('funcion-hora', '[["t1",1,60000]]'),
('funcion-modulo', '[["t1",4.25,220000],["t2",4.25,220000],["t3",14,750000],["t4",4.25,220000],["t5",1.25,80000]]'),
('taller-ia', '[["t1",1.25,60000],["t2",3.75,170000],["t3",5,220000]]'),
('contratos-firma', '[["t1",2,90000],["t2",4,170000],["t3",8,340000],["t4",2,90000]]'),
('tienda-online', '[["t1",3.75,180000],["t2",9.25,440000],["t3",11,530000],["t4",5.5,260000],["t5",3.75,180000],["t6",5.5,260000],["t7",2.75,130000],["t8",1.75,90000],["t9",4.75,220000],["t10",6.5,390000],["t11",8,480000]]'),
('pago-en-linea', '[["t1",2.5,110000],["t2",4,180000],["t3",6.25,280000],["t4",2.25,110000],["t5",2.25,100000],["t6",1.5,70000],["t7",3.25,140000],["t8",16,960000]]'),
('productos-admin', '[["t1",1.75,80000],["t2",5.5,230000],["t3",3.75,160000],["t4",1.75,80000],["t5",3.5,160000],["t6",1.75,80000],["t7",6.5,390000]]'),
('traslado-tienda', '[["t1",2,80000],["t2",5,210000],["t3",2,80000],["t4",3,120000],["t5",6.5,390000]]'),
('stock-bodegas', '[["t1",5,240000],["t2",3.75,180000],["t3",10,470000],["t4",7.5,350000],["t5",3.75,180000],["t6",5,240000],["t7",5,230000],["t8",6.5,390000],["t9",10,600000]]'),
('pedidos-despacho', '[["t1",2.5,120000],["t2",3.75,180000],["t3",6.5,300000],["t4",7.75,370000],["t5",6.5,300000],["t6",3.75,180000],["t7",5.25,240000],["t8",16,960000],["t9",8,480000]]'),
('compras-proveedores', '[["t1",2.5,110000],["t2",8.5,380000],["t3",4.75,220000],["t4",4.75,220000],["t5",3.5,160000],["t6",3.5,210000]]'),
('canal-empresas', '[["t1",2.75,130000],["t2",1.75,90000],["t3",7.5,340000],["t4",5.5,250000],["t5",3.75,170000],["t6",4.75,210000],["t7",13,780000]]'),
('asistente-manuales', '[["t1",6.25,360000],["t2",12.5,730000],["t3",6.25,360000],["t4",7.75,450000],["t5",4.75,270000],["t6",3.25,180000],["t7",9.25,540000],["t8",6.5,390000]]'),
('usuarios-permisos', '[["t1",2.5,100000],["t2",8.75,340000],["t3",3.75,150000],["t4",2.5,100000],["t5",2.5,100000],["t6",5,300000]]'),
('correos-plantillas', '[["t1",1.75,90000,"Definir plantillas y textos","requerimientos",1],["t2",2.75,130000,"Plantillas con la marca, editables","desarrollo",1],["t3",2.75,130000,"Envío desde la ficha del cliente","desarrollo",1],["t4",1.75,90000,"Conexión del correo de la empresa","desarrollo",1],["t5",2.5,130000,"Correos automáticos según la etapa","desarrollo",0],["t6",1.75,80000,"Registro de enviados y abiertos","desarrollo",0],["t7",0.75,40000,"Prueba de llegada, para no caer en spam","pruebas",1]]')
)
update public.cotizador_items c set datos = jsonb_set(c.datos, '{tareas}', (
  select jsonb_agg(coalesce(v.y, '{}'::jsonb) || jsonb_build_object('id', x.e->0, 'horas', x.e->1, 'valor', x.e->2)
      || case when x.e->3 is null then '{}'::jsonb else jsonb_build_object('nombre', x.e->3) end
      || case when x.e->4 is null then '{}'::jsonb else jsonb_build_object('fase', x.e->4) end
      || case when x.e->5 = '1'::jsonb then '{"fija":true}'::jsonb else '{}'::jsonb end order by x.o)
  from jsonb_array_elements(t.lista::jsonb) with ordinality x(e, o)
  left join lateral (select y from jsonb_array_elements(coalesce(c.datos->'tareas', '[]'::jsonb)) y where y->'id' = x.e->0) v on true))
from t where c.id = t.id;
update public.cotizador_items set datos = jsonb_set(jsonb_set(datos, '{tareas,4,quita}', '"Correos automáticos según la etapa"'), '{tareas,5,quita}', '"Registro de enviados y abiertos"') where id = 'correos-plantillas';

update public.cotizador_items c set aprobado = false, datos = c.datos || jsonb_build_object('mensual', p.m, 'costo_mensual', p.c, 'piso_mensual', p.pi)
from (values ('mantencion', 190000, 98255, 115000), ('crecimiento', 390000, 157255, 185000), ('integral', 950000, 530755, 615000)) p(id, m, c, pi) where c.id = p.id;
