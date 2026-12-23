// Respaldo de datos: llaves, apertura de copias y archivo de recuperación.
// Todo ocurre en el navegador: ni la clave ni los datos abiertos salen de este equipo.
// Usa window.openpgp (panel/vendor). Las copias son PGP estándar: también se abren con GnuPG.
window.HZRespaldo = (function () {
  'use strict';

  function hex(bytes) {
    return Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function aleatorio(n) { return crypto.getRandomValues(new Uint8Array(n)); }

  // Cinco grupos de cinco caracteres, sin letras que se confundan (l, 1, o, 0): unos 123 bits.
  function claveSegura() {
    var letras = 'abcdefghijkmnpqrstuvwxyz23456789', grupos = [];
    var b = aleatorio(25); // 32 símbolos: b % 32 no introduce sesgo
    for (var g = 0; g < 5; g++) {
      grupos.push(Array.from(b.slice(g * 5, g * 5 + 5), function (x) { return letras[x % 32]; }).join(''));
    }
    return grupos.join('-');
  }

  async function crearLlaves(clave) {
    var par = await openpgp.generateKey({
      type: 'rsa', rsaBits: 3072, userIDs: [{ name: 'Respaldo Hito Zero' }], passphrase: clave, format: 'armored'
    });
    var token = hex(aleatorio(32));
    var huella = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    return { publica: par.publicKey, privada: par.privateKey, token: token, tokenHash: hex(new Uint8Array(huella)) };
  }

  // Abre el archivo de una copia con la clave. Lanza un error entendible si algo no calza.
  async function abrir(texto, clave) {
    var copia;
    try { copia = JSON.parse(texto); } catch (e) { copia = null; }
    if (!copia || copia.tipo !== 'respaldo-hitozero' || !copia.datos) {
      throw new Error('Ese archivo no es una copia del panel de Hito Zero, o está incompleto.');
    }
    var privada = await openpgp.readPrivateKey({ armoredKey: copia.llave_privada });
    try { privada = await openpgp.decryptKey({ privateKey: privada, passphrase: clave }); }
    catch (e) { throw new Error('La clave no corresponde a esta copia.'); }
    try {
      var r = await openpgp.decrypt({ message: await openpgp.readMessage({ armoredMessage: copia.datos }), decryptionKeys: privada });
      return JSON.parse(r.data);
    } catch (e) { throw new Error('La copia está dañada: no se pudo leer. Prueba con la de otro día.'); }
  }

  // Texto SQL literal con un delimitador que no puede aparecer en el contenido.
  function literal(texto) {
    var marca;
    do { marca = '$hz' + hex(aleatorio(8)) + '$'; } while (texto.indexOf(marca) >= 0);
    return marca + texto + marca;
  }
  function nombre(id) { return '"' + String(id).replace(/"/g, '""') + '"'; }

  // Arma el SQL de recuperación.
  //   modo 'faltantes': agrega solo las filas que ya no están; no toca las que existen.
  //   modo 'completo':  deja las tablas elegidas exactamente como en la copia.
  // Es una sola operación: si algo no calza, la base queda como estaba.
  function armarSql(datos, tablas, modo) {
    var completo = modo === 'completo';
    var s = [
      '-- Recuperación de datos de Hito Zero',
      '-- Copia del ' + datos.generado_en + ' · modo: ' + (completo ? 'dejar todo como en la copia' : 'recuperar solo lo que falta'),
      '-- Contiene datos de clientes sin cifrar: borra este archivo al terminar.',
      'begin;',
      "set local statement_timeout = '10min';",
      '-- Sin disparadores: no se crean actividades ni avisos por recuperar datos.',
      'set local session_replication_role = replica;',
      'create temp table hz_copia (tabla text primary key, filas jsonb) on commit drop;'
    ];
    tablas.forEach(function (t) {
      s.push('insert into hz_copia values (' + literal(t) + ', ' + literal(JSON.stringify(datos.tablas[t].filas)) + ');');
    });

    // En un proyecto nuevo el usuario tiene otro identificador: se busca por correo.
    s.push('do $hz$', 'declare u record; nuevo uuid;', 'begin',
      '  for u in select * from jsonb_to_recordset(' + literal(JSON.stringify(datos.usuarios)) + '::jsonb) as x(id uuid, email text) loop',
      '    select id into nuevo from auth.users where lower(email) = lower(u.email);',
      '    if nuevo is null then',
      "      raise exception 'Falta crear el usuario % en Authentication > Users antes de recuperar', u.email;",
      '    end if;',
      '    if nuevo <> u.id then',
      '      update hz_copia set filas = replace(filas::text, u.id::text, nuevo::text)::jsonb where true;',
      '    end if;',
      '  end loop;',
      'end $hz$;');

    if (completo) tablas.forEach(function (t) { s.push('delete from public.' + nombre(t) + ' where true;'); });
    tablas.forEach(function (t) {
      var cols = datos.tablas[t].columnas.map(nombre).join(', ');
      s.push('insert into public.' + nombre(t) + ' (' + cols + ') overriding system value' +
        ' select ' + cols + ' from jsonb_populate_recordset(null::public.' + nombre(t) + ', (select filas from hz_copia where tabla = ' + literal(t) + '))' +
        (completo ? ';' : ' on conflict do nothing;'));
    });

    // Contadores automáticos y revisión de relaciones (por ejemplo, actividades sin su cliente).
    s.push('do $hz$', 'declare c record; huerfanas bigint;', 'begin',
      '  for c in',
      "    select format('%I.%I', table_schema, table_name) as tabla, column_name as columna,",
      "           pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) as secuencia",
      "    from information_schema.columns where table_schema = 'public'",
      "      and pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) is not null",
      "      and table_name in (select tabla from hz_copia)",
      '  loop',
      "    execute format('select setval(%L, greatest((select coalesce(max(%I), 0) from %s) + 1, nextval(%L)), false)', c.secuencia, c.columna, c.tabla, c.secuencia);",
      '  end loop;',
      '  for c in',
      '    select k.conname, k.conrelid::regclass::text as hija, k.confrelid::regclass::text as madre,',
      "      (select string_agg(format('h.%I = m.%I', a.attname, b.attname), ' and ') from unnest(k.conkey, k.confkey) as p(x, y)",
      '         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = p.x join pg_attribute b on b.attrelid = k.confrelid and b.attnum = p.y) as union_,',
      "      (select string_agg(format('h.%I is not null', a.attname), ' and ') from unnest(k.conkey) as p(x) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = p.x) as llenas",
      "    from pg_constraint k where k.contype = 'f' and k.connamespace = 'public'::regnamespace",
      '  loop',
      "    execute format('select count(*) from %s h where %s and not exists (select 1 from %s m where %s)', c.hija, c.llenas, c.madre, c.union_) into huerfanas;",
      '    if huerfanas > 0 then',
      "      raise exception 'No se recuperó nada: % filas de % quedarían sin su registro en %', huerfanas, c.hija, c.madre;",
      '    end if;',
      '  end loop;',
      'end $hz$;',
      'commit;',
      "select 'Recuperación completa' as resultado;");
    return s.join('\n') + '\n';
  }

  return { claveSegura: claveSegura, crearLlaves: crearLlaves, abrir: abrir, armarSql: armarSql };
})();
