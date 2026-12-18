// Imports
import {
  Home,
  ArrowLeftRight,
  Users,
  BarChart3,
  Settings
} from 'lucide-vue-next';

// Navegação diária (v3): 4 destinos principais + Manutenção à parte.
// Importar/Configurações antigos redirecionam para /manutencao.
export const navItems = [
  { to: '/', label: 'Início', icon: Home },
  { to: '/movimentos', label: 'Movimentos', icon: ArrowLeftRight },
  { to: '/pessoas', label: 'Perfis', icon: Users },
  { to: '/estatisticas', label: 'Análise', icon: BarChart3 }
];

export const maintenanceItem = {
  to: '/manutencao',
  label: 'Manutenção',
  icon: Settings,
  showQuarantineBadge: true
};
