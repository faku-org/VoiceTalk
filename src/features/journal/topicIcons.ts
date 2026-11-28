import {
  Briefcase,
  Calendar,
  Coins,
  Heart,
  Home,
  Lightbulb,
  Plane,
  Smile,
  Tag,
  Users,
  UtensilsCrossed,
  GraduationCap,
  Dumbbell,
  Music,
  type LucideIcon,
} from 'lucide-react'
import { fold } from './group'

// Keyword -> icon. Order matters: the first rule that matches wins. Words are matched on the accent-free, lowercase
// topic, so "Presupuesto" and "presupuesto" are the same.
const RULES: ReadonlyArray<readonly [RegExp, LucideIcon]> = [
  [
    /dinero|gasto|presupuesto|finanz|ahorro|sueldo|pago|factura|impuesto|deuda|banco|inversion/,
    Coins,
  ],
  [
    /trabajo|entrevista|informe|reunion|proyecto|cliente|jefe|empleo|oficina|equipo/,
    Briefcase,
  ],
  [
    /familia|hermano|hermana|madre|padre|mama|papa|hijo|hija|abuelo|abuela|pareja/,
    Users,
  ],
  [/viaje|vacacion|vuelo|hotel|playa|montana|excursion/, Plane],
  [/salud|medico|doctor|dolor|enfermedad|terapia|dormir|sueno/, Heart],
  [/casa|hogar|mudanza|alquiler|piso|cocina/, Home],
  [/comida|cena|almuerzo|receta|restaurante|desayuno/, UtensilsCrossed],
  [/estudio|examen|curso|clase|universidad|escuela|aprender/, GraduationCap],
  [/ejercicio|gimnasio|deporte|correr|entrenamiento/, Dumbbell],
  [/musica|cancion|concierto|guitarra/, Music],
  [/idea|plan|decision|meta|objetivo|futuro/, Lightbulb],
  [/fecha|cita|agenda|calendario|cumpleanos|manana|viernes|lunes/, Calendar],
  [/nervio|ansiedad|estres|miedo|tristeza|alegria|emocion|animo|sentir/, Smile],
]

/** The icon that best suits a topic; a plain tag when nothing matches. */
export function topicIcon(topic: string): LucideIcon {
  const key = fold(topic)
  for (const [pattern, icon] of RULES) if (pattern.test(key)) return icon
  return Tag
}
