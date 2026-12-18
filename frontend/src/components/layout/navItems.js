// Imports
import {
  LayoutDashboard,
  ArrowLeftRight,
  UploadCloud,
  Users,
  BarChart3,
  Settings
} from 'lucide-vue-next';

// Variables
export const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/movimentos', label: 'Movimentos', icon: ArrowLeftRight },
  { to: '/importar', label: 'Importar & Quarentena', icon: UploadCloud, showQuarantineBadge: true },
  { to: '/pessoas', label: 'Pessoas & Dívidas', icon: Users },
  { to: '/estatisticas', label: 'Estatísticas', icon: BarChart3 },
  { to: '/configuracoes', label: 'Configurações', icon: Settings }
];
