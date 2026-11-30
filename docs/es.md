# Luminus

Los precios de su proveedor de energía belga Luminus en Gladys: el precio hora a hora de un contrato **dinámico** y las tarifas de los contratos **fijos** y **variables** (electricidad y gas).

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Luminus** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

- **Correo electrónico** y **Contraseña**: los de su área de cliente [My Luminus](https://www.luminus.be/myluminus/). La integración se conecta como su navegador; la contraseña se queda en Gladys y nunca aparece en los registros.
- **Tarificación de la electricidad**: _Automática_ reconoce un contrato dinámico por el nombre del producto («Dynamic»). Elija _Dinámica_ o _Fija o variable_ para imponerlo.
- **Fórmula dinámica** (opcional): solo si My Luminus no da fórmula para su contrato dinámico. Copie la de su ficha de precios, p. ej. `0.00102 x Belpex + 0.0145` (€/kWh sin IVA, aplicados al precio Belpex en €/MWh).
- **Relectura de contratos**: cada cuántas horas se vuelven a leer los contratos en My Luminus (6 por defecto).

Guarde y haga clic en **Probar la conexión**: el número de contadores encontrados y sus productos aparecen bajo el botón.

## Dispositivos

Cada contador (EAN) de la cuenta se convierte en un dispositivo en la pestaña **Descubrimiento**: _Luminus electricity 5414…_ o _Luminus gas 5414…_. Añádalo para obtener:

- un precio por tarifa del contrato, en €/kWh IVA incluido: tarifa única, día, noche, nocturna exclusiva, punta / valle / supervalle (SmartFlex) y las tarifas de inyección;
- la cuota fija anual, en €.

En un **contrato fijo o variable**, los precios son los del mes en curso, tal como los muestra My Luminus. En un **contrato dinámico**, el precio cambia cada hora: la integración aplica la fórmula de su contrato al precio belga del mercado diario (Belpex) de esa hora y añade el IVA del 6 %. Los precios del mercado vienen de la API pública [Energy-Charts](https://energy-charts.info) (Fraunhofer ISE, datos EPEX SPOT); los del día siguiente se conocen hacia las 13:00.

Los dispositivos guardan el historial de precios: muéstrelo en un gráfico de Gladys.

## Escenas y paneles

### Disparadores

- **Nuevo precio horario** (contrato dinámico): al comienzo de cada hora. Filtre por contador y por nivel de precio: _negativo_, _bajo_ (el tercio más barato del día), _normal_, _alto_ (el tercio más caro). Variables: `price`, `level`, `next_price`.
- **Precios de mañana publicados** (contrato dinámico): hacia las 13:00, cuando se conocen los precios por hora del día siguiente. Variables: `min_price`, `max_price`, `average_price`, `cheapest_hour` (HH:MM).
- **Precios del contrato modificados** (contrato fijo o variable): cuando cambia una tarifa en My Luminus (nuevo mes, nuevo producto). Variables: `product`, `price`, `previous_price`.

Ejemplo: «cuando el precio horario sea _negativo_ o _bajo_, encender el termo eléctrico».

### Acciones

- **Actualizar los precios de Luminus**: vuelve a leer los contratos y el mercado. Resultados: `meters`, `dynamic_meters`.
- **Obtener el precio actual**: el precio de un contador ahora mismo. Resultados: `available`, `price`, `level`, `next_price`, `dynamic`.
- **Buscar las horas más baratas**: el bloque de N horas consecutivas más barato por venir (contrato dinámico). Resultados: `found`, `start_time`, `end_time`, `start_date`, `average_price`. Ejemplo: programar el lavavajillas a `start_time`.

### Widget «Precios de Luminus»

Elija un contador en los ajustes del widget (si no, el primer contrato dinámico o el primer contador). Para un contrato dinámico: el precio de la hora en directo, la próxima hora, el mínimo y el máximo del día, la curva de precios de hoy y de mañana, el nivel de la hora y la hora más barata. Para un contrato fijo o variable: cada tarifa y la cuota fija. El botón **Actualizar** vuelve a leer My Luminus.

## Límites

- Luminus no publica ninguna API: la integración lee el área de cliente web My Luminus. Si Luminus cambia su sitio, la lectura puede fallar; el estado de conexión lo indica en la pantalla de configuración.
- El consumo de la cuenta aún no se lee: el área de cliente no documenta ningún punto de acceso para ello.
- Las cuentas con varios socios comerciales (varias direcciones) solo leen el socio activo.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad de Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-luminus/issues).
