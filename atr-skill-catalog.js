const { Skill, safeFindOrCreate } = require('./database');

const CATALOG = [
  {
    name: 'Garde fondamentale', type: 'martial', category: 'défense', manaCost: 4, range: 'personnelle', cooldownTurns: 0,
    description: 'Le pratiquant abaisse son centre de gravité, place les avant-bras en protection et répartit son poids pour absorber une poussée sans perdre immédiatement l’équilibre. Cette garde protège surtout le buste et laisse les jambes plus exposées.',
    prerequisites: [], effects: { defense: 2, stability: 2 }, limitations: 'Ne bloque pas une attaque nettement supérieure en puissance ; une garde mal orientée laisse des ouvertures.',
    masteryDescription: 'La maîtrise se mesure à la stabilité, au placement des appuis et à la capacité de se replacer sans perdre de temps.',
    visualDescription: 'Posture compacte, pieds décalés, avant-bras relevés, léger souffle de poussière au sol.'
  },
  {
    name: 'Pas de traverse', type: 'martial', category: 'mobilité', manaCost: 3, range: 'courte', cooldownTurns: 1,
    description: 'Un déplacement latéral court qui retire le corps de la ligne d’attaque tout en gardant les épaules orientées vers l’adversaire. Il sert à créer un angle, pas à disparaître ni à franchir une grande distance.',
    prerequisites: [], effects: { agility: 2, evasion: 2 }, limitations: 'Inefficace si le terrain est encombré, si les appuis sont instables ou si le mouvement est anticipé.',
    masteryDescription: 'La maîtrise dépend du timing, de la distance réellement gagnée et de la conservation de l’équilibre.',
    visualDescription: 'Déplacement sec sur le côté, traînée légère au niveau des bottes, silhouette restant face à la cible.'
  },
  {
    name: 'Frappe courte contrôlée', type: 'martial', category: 'attaque', manaCost: 0, range: 'contact', cooldownTurns: 0,
    description: 'Une frappe directe de faible amplitude destinée à tester une ouverture et à toucher une cible d’entraînement sans engager tout le poids du corps. La technique privilégie le contrôle à la puissance brute.',
    prerequisites: [], effects: { damage: 4, precision: 3 }, limitations: 'N’a qu’une portée de contact ; une mauvaise distance réduit fortement son efficacité.',
    masteryDescription: 'La maîtrise exige un alignement correct, une trajectoire nette et un arrêt volontaire au point choisi.',
    visualDescription: 'Un mouvement bref et lisible, impact sourd sur la cible, sans explosion d’énergie.'
  },
  {
    name: 'Impulsion de mana', type: 'magic', category: 'contrôle', manaCost: 12, range: 'courte', cooldownTurns: 2,
    description: 'Le lanceur rassemble une petite quantité de mana dans la paume puis la libère en une impulsion compacte. Elle peut déplacer un objet léger ou déséquilibrer une cible proche, mais ne constitue pas un projectile perforant.',
    prerequisites: ['Contrôle du mana I'], effects: { stagger: 2, force: 5 }, limitations: 'Consomme du mana ; perd rapidement de l’efficacité avec la distance et ne traverse pas les protections solides.',
    masteryDescription: 'La maîtrise dépend de la stabilité du flux, du dosage et de la précision de la libération.',
    visualDescription: 'Halo bleu pâle autour de la paume, onde circulaire discrète qui déforme brièvement l’air.'
  },
  {
    name: 'Voile de mana', type: 'magic', category: 'renforcement', manaCost: 10, range: 'personnelle', cooldownTurns: 3,
    description: 'Une fine couche de mana épouse momentanément les membres du lanceur pour soutenir une action physique et amortir une partie d’un choc. Elle ne remplace ni l’armure ni une défense experte.',
    prerequisites: ['Contrôle du mana I'], effects: { defense: 3, strength: 2 }, limitations: 'Durée courte ; demande une concentration continue et s’effondre sous une perturbation importante.',
    masteryDescription: 'La maîtrise se voit dans la régularité de la couche, la faible perte de mana et le maintien du contrôle pendant le mouvement.',
    visualDescription: 'Liseré lumineux translucide suivant les bras et les épaules, pulsation régulière.'
  }
];

async function seedAtrSkills() {
  for (const skill of CATALOG) {
    await safeFindOrCreate(Skill, { where: { name: skill.name }, defaults: skill });
  }
  console.log('[ATR SKILLS] Catalogue de techniques vérifié : ' + CATALOG.length + ' entrées.');
}

module.exports = { CATALOG, seedAtrSkills };
