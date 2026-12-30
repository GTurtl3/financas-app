// Registo seletivo do Chart.js: só o que os três gráficos da Análise usam.
// Um tipo, escala ou plugin novo tem de ser acrescentado aqui
// (coberto por tests/bundle-split.spec.js).
import {
  ArcElement, BarController, BarElement, CategoryScale, Chart, DoughnutController,
  Legend, LinearScale, LineController, LineElement, PointElement, Tooltip
} from 'chart.js';

Chart.register(
  ArcElement, BarController, BarElement, CategoryScale, DoughnutController,
  Legend, LinearScale, LineController, LineElement, PointElement, Tooltip
);

export { Chart };
