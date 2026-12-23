// El cuerpo decide qué puede percibir y hacer un bot. El cerebro solo ve esto,
// así que da igual que detrás haya un dibujo o una placa de verdad.

export const COMPONENTES = {
  ruedas: 'Ruedas',
  camara: 'Cámara',
  microfono: 'Micrófono',
  altavoz: 'Altavoz',
  tacto: 'Sensor de tacto',
  internet: 'Internet',
};

/** Internet se concede a propósito; las demás piezas vienen puestas. */
export const DE_SERIE = (pieza) => pieza !== 'internet';

export const SUCESOS = {
  puerta: 'Suena la puerta',
  visita: 'Se acerca alguien',
  caricia: 'Le acarician',
  lluvia: 'Empieza a llover',
  bateria: 'Queda poca batería',
};

export function accionesPosibles(cuerpo) {
  return cuerpo.ruedas ? ['ninguna', 'ir_puerta', 'ir_ventana', 'ir_base', 'pasear'] : ['ninguna'];
}

/** Charlando solo se mueve si se lo piden: los modelos pequeños eligen acciones al azar. */
export function pideMoverse(texto) {
  const plano = texto.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  return /\b(ve|vete|ven|anda|muevete|pasea|vuelve|acercate|sal)\b/.test(plano);
}

/** Qué llega al cerebro cuando pasa algo. `percibe: false` = no se entera. */
export function percibir(cuerpo, suceso) {
  const si = (texto) => ({ percibe: true, texto });
  const no = (motivo) => ({ percibe: false, texto: motivo });

  switch (suceso) {
    case 'puerta':
      return cuerpo.microfono ? si('Oyes que suena la puerta.') : no('No tiene micrófono.');
    case 'visita':
      if (cuerpo.camara) return si('Ves que alguien se acerca a ti.');
      if (cuerpo.microfono) return si('Oyes pasos cerca, pero no puedes ver quién es.');
      return no('No tiene cámara ni micrófono.');
    case 'caricia':
      return cuerpo.tacto ? si('Notas que te acarician.') : no('No tiene sensor de tacto.');
    case 'lluvia':
      if (cuerpo.camara) return si('Ves por la ventana que empieza a llover.');
      if (cuerpo.microfono) return si('Oyes un repiqueteo en la ventana.');
      return no('No tiene cámara ni micrófono.');
    case 'bateria':
      return si('Notas que te queda poca batería.');
    default:
      throw new Error('Suceso desconocido');
  }
}
