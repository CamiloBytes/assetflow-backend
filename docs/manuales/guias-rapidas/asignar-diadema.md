# Guía rápida: asignar una diadema

**Quién:** Técnico Nivel 1, Técnico Nivel 2, Administrador de Activos TI · **Dónde:** Asignaciones & Actas → **Gestión**

```mermaid
flowchart LR
    A([Inicio]) --> B[Seleccionar persona activa]
    B --> C[Seleccionar diadema Disponible]
    C --> D{¿Tiene otra asignación vigente?}
    D -- Sí --> E([Asignación bloqueada<br/>se muestra el motivo])
    D -- No --> F[Confirmar responsable y operador]
    F --> G[/Acta de asignación firmada/]
    G --> H([Diadema asignada])
```

## Antes de empezar
- Su **firma** debe estar cargada en *Mi perfil*.
- El colaborador debe estar **activo** (los empleados vienen de la base de empleados; no se crean a mano).
- La diadema debe estar **Disponible**.

## Pasos
1. En **Gestión**, elija **Tipo de operación: Entrega / Asignación**.
2. Busque al **colaborador** por nombre o identificación y selecciónelo.
3. Elija el **tipo de dispositivo** (diadema o YubiKey) y la **diadema** a entregar.
   - Al seleccionarla queda **reservada para usted unos 5 minutos**; otros no podrán tomarla.
4. Defina el **tipo de asignación**:
   - **Permanente**: colaborador ya contratado.
   - **Temporal**: asesor en capacitación aún no contratado (*Asesor aún no contratado formalmente*). Escriba nombre e identificación y el **formador**. Para varios asesores a la vez use [Asignación por Grupo](asignacion-temporal-excel.md).
5. Agregue **observaciones** si aplica.
6. **Firmas**: confirme que su firma figura como *Cargada en su perfil* y recoja la **firma del colaborador que recibe**.
7. Revise el **Resumen antes de generar** y la **Vista previa del acta** (use *Actualizar Vista Previa* si cambió algo).
8. Pulse **ASIGNAR**. El acta PDF se genera en segundos y puede descargarla.

![Gestión: colaborador y tipo de dispositivo](../img/asignar-1-colaborador-dispositivo.png)
*Pasos 1–3: colaborador receptor, tipo de dispositivo y diadema a asignar.*

![Gestión: sede, tipo de asignación y firma](../img/asignar-2-sede-tipo-firma.png)
*Pasos siguientes: sede, tipo de asignación (Permanente o Temporal), observaciones y firma de quien recibe.*

> 📷 Captura pendiente: *Resumen antes de generar* y *Vista previa del acta*.

## Si algo sale mal
| Mensaje o síntoma | Qué significa | Qué hacer |
|---|---|---|
| Bloqueo por asignación vigente | La persona ya tiene una diadema (incluso temporal) | Registre su devolución primero |
| La diadema no aparece | No está *Disponible* o la tiene reservada otra persona | Revise su estado; espere a que expire la reserva |
| *Falta cargarla en Mi perfil* | Su firma no está cargada | Cárguela en *Mi perfil* (solo se puede una vez) |
| *Falta la firma del colaborador* | No se recogió su firma | Pídale que firme en pantalla |
