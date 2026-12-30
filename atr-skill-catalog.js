const { Skill, safeFindOrCreate } = require('./database');
const { Op } = require('sequelize');

/**
 * Référentiel de techniques ATR.
 * Les descriptions sont des règles de jeu : télégraphie, cible, portée,
 * coût, résolution, limites et contre-jeu. Les valeurs effects sont
 * interprétées par le moteur de combat ; elles ne sont pas des dégâts garantis.
 */
const CATALOG = [
  {
    name: 'Garde fondamentale', type: 'martial', category: 'défense', manaCost: 0, range: 'personnelle', cooldownTurns: 0,
    description: 'Le personnage place un pied en retrait, fléchit légèrement les genoux et présente son avant-bras ou son arme sur la ligne d’arrivée du coup. La garde couvre prioritairement le torse ; elle ne rend pas immobile et ne protège pas automatiquement les flancs, les jambes ou le dos. Une garde bien orientée réduit l’impact et aide à conserver ses appuis, mais une attaque lourde peut la faire céder.',
    prerequisites: [], effects: { defense: 3, stability: 2, durationTurns: 1 },
    limitations: 'N’annule jamais automatiquement les dégâts. Une attaque venant d’un angle mort, une feinte ou une différence de puissance importante peut contourner ou briser la garde. La posture limite les déplacements explosifs pendant sa tenue.',
    masteryDescription: 'Le pratiquant doit orienter la garde vers la menace réelle, absorber sans perdre l’équilibre puis retrouver une posture active. La maîtrise réduit les ouvertures, pas les dégâts à zéro.',
    visualDescription: 'Plan moyen sur les appuis qui glissent d’un demi-pas ; avant-bras et arme se croisent devant le buste. Un bref éclat au point de contact souligne la déviation, puis la caméra montre les pieds qui résistent.',
    animation: { camera: 'medium_impact', vfx: 'short_guard_spark', sound: 'steel_clash' }
  },
  {
    name: 'Pas de traverse', type: 'martial', category: 'mobilité', manaCost: 0, range: 'courte', cooldownTurns: 1,
    description: 'Un pas diagonal et latéral qui retire le centre du corps de la trajectoire annoncée tout en gardant les yeux et les épaules orientés vers l’adversaire. Le mouvement sert à changer l’angle d’engagement et à ouvrir une ligne de contre ; il ne s’agit ni d’une téléportation ni d’une esquive garantie.',
    prerequisites: [], effects: { evasion: 3, reposition: 'side_angle', durationTurns: 1 },
    limitations: 'Demande un appui libre et une lecture suffisamment précoce du mouvement adverse. Un espace étroit, un sol glissant, une attaque couvrant une large zone ou une feinte peuvent neutraliser le déplacement.',
    masteryDescription: 'Le personnage sort de la ligne d’attaque avec le minimum de mouvement, conserve son équilibre et termine à une distance réellement exploitable.',
    visualDescription: 'Travelling latéral bref : le talon pivote, la silhouette quitte la ligne centrale, une traînée de poussière souligne le déplacement sans effet de disparition.',
    animation: { camera: 'lateral_tracking', vfx: 'dust_step', sound: 'cloth_swish' }
  },
  {
    name: 'Frappe courte contrôlée', type: 'martial', category: 'attaque', manaCost: 0, range: 'contact', cooldownTurns: 0,
    description: 'Une frappe compacte portée depuis une garde stable, avec une trajectoire courte et un arrêt contrôlé. Elle sert à toucher une ouverture proche, interrompre un geste ou tester la défense sans engager toute l’inertie du corps. Sa puissance dépend de la force, de l’alignement, de la distance et de la résistance de la cible.',
    prerequisites: [], effects: { basePower: 5, precision: 3, interrupt: 1 },
    limitations: 'N’atteint qu’une cible à portée de contact. Une cible hors distance n’est pas touchée ; une armure ou une garde adaptée réduit l’impact. Elle ne traverse pas les défenses.',
    masteryDescription: 'La trajectoire reste courte, le poignet aligné et le pratiquant revient en garde après l’impact. La précision et le contrôle priment sur la force brute.',
    visualDescription: 'Gros plan sur le transfert de poids, coupe rapide au moment de l’impact, petit recul de la cible si la résolution le permet ; aucun effet magique décoratif.',
    animation: { camera: 'impact_closeup', vfx: 'physical_impact', sound: 'short_thud' }
  },
  {
    name: 'Impulsion de mana', type: 'magic', category: 'contrôle', manaCost: 12, range: 'courte', cooldownTurns: 2,
    description: 'Le lanceur rassemble du mana dans sa paume ouverte, stabilise le flux puis libère une onde de pression compacte. À courte portée, l’impulsion peut repousser un objet léger, faire vaciller une cible ou interrompre une action mal ancrée. Elle transmet une poussée ; ce n’est pas un rayon perforant et elle ne traverse pas les murs.',
    prerequisites: ['Contrôle du mana I'], effects: { basePower: 4, stagger: 2, push: 'short', durationTurns: 1 },
    limitations: 'Coût fixe de 12 PM avant résolution. Portée courte, efficacité réduite par une posture ancrée ou une protection adaptée. Une cible beaucoup plus lourde peut seulement être déséquilibrée. Le sort échoue si le mana disponible est insuffisant.',
    masteryDescription: 'Le flux doit rester compact et partir dans l’axe choisi. Une bonne maîtrise dose la poussée, limite les pertes de mana et évite de déséquilibrer le lanceur.',
    visualDescription: 'Le mana se condense en anneaux fins autour de la paume ; une onde translucide déforme l’air et soulève poussière et tissus sur son passage.',
    animation: { camera: 'palm_to_target', vfx: 'blue_pressure_ring', sound: 'mana_pulse' }
  },
  {
    name: 'Voile de mana', type: 'magic', category: 'renforcement', manaCost: 10, range: 'personnelle', cooldownTurns: 3,
    description: 'Une pellicule de mana épouse les épaules, les avant-bras et le tronc. Elle renforce brièvement la cohésion du corps face aux chocs et soutient les mouvements, sans créer une armure solide. Le voile accompagne le mouvement et absorbe une part limitée de l’énergie reçue.',
    prerequisites: ['Contrôle du mana I'], effects: { defense: 3, strength: 1, durationTurns: 2 },
    limitations: 'Coûte 10 PM à l’activation. Durée limitée à deux tours de combat ; plusieurs impacts puissants peuvent dissiper le voile plus tôt. Ne protège pas des effets mentaux, du poison ou des attaques qui contournent la zone renforcée.',
    masteryDescription: 'Le flux reste réparti sans fluctuation, même pendant un déplacement ou un choc. La maîtrise améliore la stabilité et la dépense, sans supprimer le coût.',
    visualDescription: 'Un contour bleu-blanc très fin suit les épaules et les bras ; des lignes lumineuses circulent sous la surface puis s’éteignent progressivement.',
    animation: { camera: 'character_orbit', vfx: 'thin_aura_shell', sound: 'soft_mana_hum' }
  },
  {
    name: 'Découpe de mana', type: 'magic', category: 'attaque à distance', manaCost: 18, range: 'moyenne', cooldownTurns: 2,
    description: 'Le lanceur comprime une lame de mana au bord de sa main ou de son arme, puis libère une vague tranchante qui file droit devant lui. Le sort vise une cible ou une ligne étroite ; sa trajectoire est visible et peut être évitée, déviée ou amortie par une défense magique appropriée. La coupure dépend de la maîtrise du flux et de la résistance rencontrée.',
    prerequisites: ['Contrôle du mana I'], effects: { basePower: 14, damageType: 'arcane_slash', projectile: true, stagger: 1 },
    limitations: 'Coût de 18 PM. La lame perd de sa cohésion au-delà de sa portée moyenne et ne poursuit pas une cible qui change brusquement d’axe. Une barrière solide ou une défense magique adaptée peut la dissiper.',
    masteryDescription: 'Le pratiquant forme un tranchant stable, garde une trajectoire étroite et libère le sort sans dispersion. La précision augmente avec le contrôle, pas avec une puissance inventée.',
    visualDescription: 'La caméra suit une ligne bleu électrique qui se dessine le long de la main, puis une arche lumineuse fine traverse l’air avec des particules qui se dispersent à son passage.',
    animation: { camera: 'projectile_tracking', vfx: 'crescent_mana_blade', sound: 'arcane_cut' }
  },
  {
    name: 'Fente puissante', type: 'martial', category: 'attaque physique', manaCost: 0, range: 'courte', cooldownTurns: 1,
    description: 'Le combattant pousse sur sa jambe arrière et engage tout son corps dans une avancée directe, arme ou épaule en avant. La fente cherche à franchir rapidement la distance et à concentrer l’impact sur un point de la garde adverse. Elle est dangereuse si elle touche une ouverture, mais son engagement rend la récupération plus lente en cas d’échec ou de parade.',
    prerequisites: [], effects: { basePower: 12, accuracy: -1, recovery: 1, movement: 'forward_lunge' },
    limitations: 'Nécessite une ligne d’approche et une distance courte. Une esquive latérale, un obstacle ou une parade bien placée peut faire manquer la cible et laisser le combattant exposé. Les dégâts dépendent de la force, de l’arme, de la défense et du calcul du moteur.',
    masteryDescription: 'Le pratiquant synchronise poussée, extension et trajectoire, puis récupère sa garde sans perdre l’équilibre. Une fente maîtrisée reste lisible et n’est jamais automatiquement imparable.',
    visualDescription: 'Plan bas sur le pied arrière qui chasse le sol, travelling avant au rythme de la charge, éclat bref sur l’arme et arrêt net sur la réaction réelle de la cible.',
    animation: { camera: 'low_forward_dolly', vfx: 'weapon_motion_arc', sound: 'heavy_lunge' }
  },
  {
    name: 'Rupture de garde', type: 'martial', category: 'attaque technique', manaCost: 0, range: 'contact', cooldownTurns: 2,
    description: 'Une attaque lourde dirigée vers l’outil défensif ou l’axe de protection adverse. Elle cherche à déplacer la garde et à créer une ouverture plutôt qu’à infliger automatiquement une blessure importante.',
    prerequisites: ['Frappe courte contrôlée'], effects: { basePower: 8, guardPressure: 5, stagger: 1 },
    limitations: 'Moins efficace contre une défense souple ou une cible nettement plus puissante. Une attaque anticipée peut être esquivée et expose le flanc pendant la récupération.',
    masteryDescription: 'Le pratiquant identifie la structure de la garde, choisit le bon angle et récupère sa position après le contact.',
    visualDescription: 'Gros plan sur l’arme qui frappe le bord d’un bouclier ; vibration visible, étincelles brèves et recul mesuré de la garde.',
    animation: { camera: 'shield_contact', vfx: 'guard_shock', sound: 'shield_bash' }
  },
  {
    name: 'Trait de mana', type: 'magic', category: 'projectile', manaCost: 8, range: 'moyenne', cooldownTurns: 0,
    description: 'Un projectile de mana simple, compact et rapide, conçu pour toucher une cible visible sur une trajectoire directe. Il sert à apprendre la visée et le dosage du flux ; il n’explose pas et ne poursuit pas sa cible.',
    prerequisites: ['Contrôle du mana I'], effects: { basePower: 7, damageType: 'arcane', projectile: true },
    limitations: 'Coût de 8 PM par lancement. Peut être évité ou bloqué ; sa puissance baisse contre les résistances magiques et sa trajectoire est interrompue par un obstacle.',
    masteryDescription: 'Le projectile conserve sa forme jusqu’à l’impact et suit la ligne visée. La maîtrise réduit la dispersion et le gaspillage de mana.',
    visualDescription: 'Orbe allongé bleu pâle avec noyau lumineux, filaments courts derrière lui et impact en étincelles contenues.',
    animation: { camera: 'over_shoulder_projectile', vfx: 'compact_arcane_bolt', sound: 'mana_shot' }
  },
  {
    name: 'Ancrage', type: 'martial', category: 'posture', manaCost: 0, range: 'personnelle', cooldownTurns: 1,
    description: 'Le personnage élargit légèrement sa base d’appui, abaisse son centre de gravité et prépare ses jambes à résister à une poussée. Cette posture protège contre le déplacement forcé mais ralentit les changements de direction.',
    prerequisites: [], effects: { stability: 5, knockbackResistance: 4, durationTurns: 1 },
    limitations: 'Ne réduit pas directement les dégâts. Les attaques qui frappent les jambes, les effets de terrain ou une force largement supérieure peuvent rompre l’ancrage.',
    masteryDescription: 'La posture doit rester stable sans verrouiller les articulations ; le personnage doit pouvoir relâcher l’ancrage au bon moment.',
    visualDescription: 'Plan rapproché sur les bottes qui prennent appui, poussière repoussée en cercle discret, caméra stable.',
    animation: { camera: 'grounded_low_shot', vfx: 'ground_dust_ring', sound: 'grounded_step' }
  },
  {
    name: 'Lecture du flux', type: 'magic', category: 'perception', manaCost: 5, range: 'courte', cooldownTurns: 3,
    description: 'Le lanceur calme sa respiration et laisse son mana effleurer l’environnement immédiat afin de repérer les variations anormales : présence d’une source magique, sort en préparation ou résidu récent. Cette lecture fournit des indices, jamais une connaissance parfaite de l’identité ou des intentions.',
    prerequisites: ['Contrôle du mana I'], effects: { detectMagic: true, durationTurns: 1 },
    limitations: 'Coût de 5 PM. Portée courte ; les signatures masquées, les interférences et les sources multiples rendent l’interprétation incertaine. Ne révèle pas automatiquement les pièges physiques ni les pensées.',
    masteryDescription: 'Le pratiquant distingue une signature utile du bruit ambiant et sait reconnaître quand l’information est trop faible pour conclure.',
    visualDescription: 'Le décor s’assombrit légèrement ; de fins filaments colorés apparaissent autour des sources magiques détectables, sans silhouette révélée artificiellement.',
    animation: { camera: 'subtle_focus_pull', vfx: 'mana_trace_lines', sound: 'resonance_ping' }
  },
  {
    name: 'Sceau de concentration', type: 'magic', category: 'préparation', manaCost: 6, range: 'personnelle', cooldownTurns: 3,
    description: 'Le lanceur stabilise son souffle et organise le flux de mana avant une technique suivante. Cette préparation améliore la régularité du prochain sort, mais demande un instant pendant lequel le personnage ne mène pas d’attaque.',
    prerequisites: ['Contrôle du mana I'], effects: { nextSpellControl: 2, durationTurns: 1 },
    limitations: 'Coût de 6 PM. L’effet est consommé par le prochain sort ou expire après un tour ; une interruption pendant la concentration annule la préparation sans remboursement automatique.',
    masteryDescription: 'Le flux est préparé sans fuite et la transition vers le sort suivant reste fluide. Le sceau ne multiplie pas arbitrairement les dégâts.',
    visualDescription: 'Un cercle runique discret se forme sous les doigts, puis se resserre autour du poignet avant de s’éteindre.',
    animation: { camera: 'hand_detail', vfx: 'small_rune_seal', sound: 'rune_chime' }
  }
];


const GENERATED_ASPECTS = [
  { key:'martial', label:'Art martial', damage:'physical', mana:0 },
  { key:'fire', label:'Flamme', damage:'fire', mana:4 },
  { key:'water', label:'Marée', damage:'water', mana:4 },
  { key:'wind', label:'Vent', damage:'wind', mana:4 },
  { key:'earth', label:'Terre', damage:'earth', mana:4 },
  { key:'lightning', label:'Foudre', damage:'lightning', mana:5 },
  { key:'ice', label:'Givre', damage:'ice', mana:5 },
  { key:'light', label:'Lumière', damage:'light', mana:5 },
  { key:'shadow', label:'Ombre', damage:'shadow', mana:5 },
  { key:'space', label:'Espace', damage:'spatial', mana:7 }
];
const GENERATED_FORMS = [
  { key:'strike', label:'Frappe', category:'attaque', range:'contact', base:6, effect:'power' },
  { key:'bolt', label:'Trait', category:'attaque', range:'longue', base:7, effect:'projectile' },
  { key:'wave', label:'Onde', category:'zone', range:'moyenne', base:5, effect:'area' },
  { key:'guard', label:'Garde', category:'défense', range:'personnelle', base:3, effect:'defense' },
  { key:'ward', label:'Barrière', category:'défense', range:'courte', base:4, effect:'barrier' },
  { key:'step', label:'Pas', category:'mobilité', range:'personnelle', base:3, effect:'mobility' },
  { key:'bind', label:'Entrave', category:'contrôle', range:'moyenne', base:2, effect:'control' },
  { key:'surge', label:'Renforcement', category:'soutien', range:'personnelle', base:2, effect:'boost' },
  { key:'sense', label:'Perception', category:'perception', range:'moyenne', base:2, effect:'sense' },
  { key:'counter', label:'Contre', category:'contre', range:'courte', base:3, effect:'counter' }
];
const ROMAN_TIERS = ['I','II','III','IV','V','VI','VII','VIII','IX','X'];

function buildGeneratedTechniques() {
  const generated = [];
  for (const aspect of GENERATED_ASPECTS) {
    for (const form of GENERATED_FORMS) {
      for (let tier = 1; tier <= 10; tier++) {
        const name = 'ATR • ' + aspect.label + ' • ' + form.label + ' • Palier ' + ROMAN_TIERS[tier - 1];
        const previousName = tier > 1
          ? 'ATR • ' + aspect.label + ' • ' + form.label + ' • Palier ' + ROMAN_TIERS[tier - 2]
          : null;
        const strength = form.base + tier * 2;
        const manaCost = aspect.mana === 0 ? 0 : aspect.mana + tier * (aspect.mana >= 7 ? 3 : 2);
        const effects = { damageType: aspect.damage, durationTurns: form.effect === 'guard' || form.effect === 'barrier' || form.effect === 'boost' || form.effect === 'control' ? Math.min(3, 1 + Math.floor((tier - 1) / 4)) : 1 };
        if (form.effect === 'power') Object.assign(effects, { basePower: strength, precision: Math.max(1, 5 - Math.floor(tier / 3)) });
        if (form.effect === 'projectile') Object.assign(effects, { basePower: strength, projectile: true, stagger: Math.floor(tier / 3) });
        if (form.effect === 'area') Object.assign(effects, { basePower: strength, area: 'small', push: tier >= 5 ? 'medium' : 'short' });
        if (form.effect === 'defense') Object.assign(effects, { defense: strength, stability: Math.ceil(tier / 2) });
        if (form.effect === 'barrier') Object.assign(effects, { defense: strength + 2, barrier: true, stability: Math.ceil(tier / 2) });
        if (form.effect === 'mobility') Object.assign(effects, { evasion: strength, reposition: 'short_step' });
        if (form.effect === 'control') Object.assign(effects, { control: strength, stagger: Math.floor(tier / 2), restraint: true });
        if (form.effect === 'boost') Object.assign(effects, { strength: strength, agility: Math.floor(strength / 2) });
        if (form.effect === 'sense') Object.assign(effects, { detectMagic: aspect.key !== 'martial', detectMovement: true, perception: strength });
        if (form.effect === 'counter') Object.assign(effects, { counter: strength, guardPressure: Math.ceil(strength / 2), interrupt: 1 });
        const limitations = aspect.key === 'martial'
          ? 'Technique physique : exige une posture et un appui adaptés. Aucun effet surnaturel, aucune portée au-delà de la distance indiquée.'
          : 'La signature élémentaire dépend de l’affinité du pratiquant. Une résistance, une protection adaptée, une rupture de concentration ou un mauvais angle peuvent réduire ou annuler l’effet.';
        generated.push({
          name,
          type: aspect.key === 'martial' ? 'martial' : 'magic',
          category: form.category,
          manaCost,
          range: form.range,
          cooldownTurns: Math.max(0, Math.floor((tier - 1) / 3) + (form.effect === 'area' || form.effect === 'barrier' ? 1 : 0)),
          prerequisites: previousName ? [previousName] : [],
          effects,
          limitations,
          description: form.label + ' de ' + aspect.label.toLowerCase() + ' au palier ' + ROMAN_TIERS[tier - 1] + '. La technique produit un effet de niveau ' + strength + ' dans la catégorie ' + form.category + ', à la portée ' + form.range + '. Sa réussite dépend de la maîtrise, de la distance, du timing, de la défense adverse et des ressources réellement disponibles.',
          masteryDescription: 'La maîtrise réduit les pertes de contrôle et améliore le choix du moment. Elle ne supprime ni les coûts, ni les contres, ni les limites de portée.',
          visualDescription: 'Illustration anime/manhwa : ' + form.label.toLowerCase() + ' clairement lisible, signature visuelle ' + aspect.label.toLowerCase() + ', intensité correspondant au palier ' + ROMAN_TIERS[tier - 1] + ', silhouette et cible visibles, sans texte ni logo.',
          animation: { camera: form.effect === 'sense' ? 'subtle_focus_pull' : form.effect === 'mobility' ? 'lateral_tracking' : 'medium_impact', vfx: aspect.key + '_' + form.key + '_tier_' + tier, sound: aspect.key + '_' + form.key }
        });
      }
    }
  }
  return generated;
}
const GENERATED_CATALOG = buildGeneratedTechniques();

async function seedAtrSkills() {
  let created = 0;
  let updated = 0;
  for (const skill of CATALOG) {
    const [row, wasCreated] = await safeFindOrCreate(Skill, {
      where: { name: skill.name },
      defaults: skill
    });
    if (wasCreated) {
      created++;
      continue;
    }
    await row.update(skill);
    updated++;
  }

  // 10 affinités × 10 formes × 10 paliers = 1 000 techniques distinctes.
  // Batch insertion is idempotent and never changes a player's learned skills.
  const existingGenerated = await Skill.count({ where: { name: { [Op.like]: 'ATR • %' } } });
  if (existingGenerated < GENERATED_CATALOG.length) {
    for (let i = 0; i < GENERATED_CATALOG.length; i += 100) {
      await Skill.bulkCreate(GENERATED_CATALOG.slice(i, i + 100), {
        ignoreDuplicates: true,
        validate: true
      });
    }
  }
  const generatedCount = await Skill.count({ where: { name: { [Op.like]: 'ATR • %' } } });
  console.log('[ATR SKILLS] Catalogue synchronisé : ' + CATALOG.length + ' techniques fondamentales + ' +
    generatedCount + ' techniques structurées (' + created + ' créées, ' + updated + ' actualisées).');
  return { curated: CATALOG.length, generated: generatedCount, total: CATALOG.length + generatedCount };
}

module.exports = { CATALOG, GENERATED_CATALOG, seedAtrSkills };
