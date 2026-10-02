import { construirFecha, normalizarCedula, normalizarPlaca } from './normalizadores';

describe('normalizarPlaca', () => {
  it('unifica guion, comilla simple y sin separador en el formato canónico "1528-XXXXX" (nomenclatura general de diadema)', () => {
    expect(normalizarPlaca('1528-39147')).toBe('1528-39147');
    expect(normalizarPlaca("1528'39147")).toBe('1528-39147');
    expect(normalizarPlaca('152839147')).toBe('1528-39147');
    expect(normalizarPlaca('1528`39147')).toBe('1528-39147');
    expect(normalizarPlaca(' 1528 39147 ')).toBe('1528-39147');
  });

  it('respeta la excepción de Jabra ("15281001-XXXX"), sin confundirla con el prefijo genérico "1528"', () => {
    expect(normalizarPlaca('15281001-1774')).toBe('15281001-1774');
    expect(normalizarPlaca("15281001'1774")).toBe('15281001-1774');
    expect(normalizarPlaca('152810011774')).toBe('15281001-1774');
  });

  it('unifica también la serie EC (otra nomenclatura de diadema confirmada)', () => {
    expect(normalizarPlaca('EC-000613')).toBe('EC-000613');
    expect(normalizarPlaca("EC'000613")).toBe('EC-000613');
    expect(normalizarPlaca('EC000613')).toBe('EC-000613');
  });

  it('corrige "1258" como typo recurrente de "1528" (transposición de dígitos adyacentes)', () => {
    expect(normalizarPlaca('1258-35005')).toBe('1528-35005');
    expect(normalizarPlaca('125839521')).toBe('1528-39521');
  });

  it('corrige una sustitución de un solo dígito en el prefijo (ej. "1525" en vez de "1528")', () => {
    expect(normalizarPlaca('152539116')).toBe('1528-39116');
  });

  it('corrige un dígito faltante en el prefijo (ej. "152-40571" en vez de "1528-40571")', () => {
    expect(normalizarPlaca('152-40571')).toBe('1528-40571');
  });

  it('no corrige un prefijo parecido si ninguna lectura posible deja el sufijo en el largo esperado (evita adivinar mal)', () => {
    // "1524-8": ni "1524"+"8" (sufijo de 1) ni "152"+"48" (sufijo de 2) dan el largo dominante
    // de 5 dígitos -> no hay corrección segura, se deja exactamente como vino.
    expect(normalizarPlaca('1524-8')).toBe('1524-8');
  });

  it('inserta el "1001" faltante en Jabra cuando el sufijo de 4 dígitos coincide con el genérico "1528-XXXX" (confirmado por el negocio, solo aplica con marca Jabra)', () => {
    expect(normalizarPlaca('1528-1887', 'JABRA')).toBe('15281001-1887');
    expect(normalizarPlaca('1528-1825', 'Jabra')).toBe('15281001-1825');
  });

  it('NO toca un sufijo de 4 dígitos "1528-XXXX" de otra marca (Logitech/XKIM también usan ese largo legítimamente)', () => {
    expect(normalizarPlaca('1528-3667', 'LOGITECH')).toBe('1528-3667');
    expect(normalizarPlaca('1528-3915', 'XKIM')).toBe('1528-3915');
    expect(normalizarPlaca('1528-1887')).toBe('1528-1887'); // sin marca, no se asume Jabra
  });

  it('corrige el caso puntual "152581001-1823" (dígito de más, confirmado por la existencia de "15281001-1823")', () => {
    expect(normalizarPlaca('152581001-1823')).toBe('15281001-1823');
  });

  it('deja intacto cualquier identificador que no coincida con una nomenclatura de diadema conocida (no inventa un formato)', () => {
    expect(normalizarPlaca('QA-UI-TEST-0002')).toBe('QA-UI-TEST-0002');
  });

  it('trata N/A, NA y vacío como sin placa', () => {
    expect(normalizarPlaca('N/A')).toBeNull();
    expect(normalizarPlaca('NA')).toBeNull();
    expect(normalizarPlaca('')).toBeNull();
    expect(normalizarPlaca(null)).toBeNull();
  });
});

describe('normalizarCedula', () => {
  it('quita puntos, espacios y ceros a la izquierda', () => {
    expect(normalizarCedula('1.234.567')).toBe('1234567');
    expect(normalizarCedula(' 1234567 ')).toBe('1234567');
    expect(normalizarCedula('01234567')).toBe('1234567');
  });
});

describe('construirFecha', () => {
  it('parsea día/mes/año numéricos válidos', () => {
    const f = construirFecha('17', '10', '2024');
    expect(f?.toISOString().slice(0, 10)).toBe('2024-10-17');
  });

  it('rechaza fechas con año fuera de rango razonable (dato corrupto real encontrado en los Excel)', () => {
    expect(construirFecha('1', '1', '46189')).toBeNull();
  });

  it('rechaza cuando falta algún componente', () => {
    expect(construirFecha('', '10', '2024')).toBeNull();
  });
});
