const { DataTypes, Op } = require('sequelize');
const { sequelize, Player, School, NPC, Quest } = require('./database');

const AcademyEnrollment = sequelize.define('AcademyEnrollment', {
  playerWhatsappId: { type: DataTypes.STRING, primaryKey: true },
  schoolId: { type: DataTypes.INTEGER, allowNull: false },
  schoolName: { type: DataTypes.STRING, allowNull: false },
  academicYear: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  classGroup: { type: DataTypes.STRING, allowNull: false },
  roomNumber: { type: DataTypes.STRING, allowNull: false, unique: true },
  enrolledAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  schedule: {
    type: DataTypes.TEXT, allowNull: false, defaultValue: '[]',
    get() { try { return JSON.parse(this.getDataValue('schedule') || '[]'); } catch { return []; } },
    set(value) { this.setDataValue('schedule', JSON.stringify(value || [])); }
  },
  attendance: {
    type: DataTypes.TEXT, allowNull: false, defaultValue: '{}',
    get() { try { return JSON.parse(this.getDataValue('attendance') || '{}'); } catch { return {}; } },
    set(value) { this.setDataValue('attendance', JSON.stringify(value || {})); }
  }
}, { indexes: [{ unique: true, fields: ['playerWhatsappId'] }] });

const WEEKDAY_SUBJECTS = [
  ['Fondamentaux de classe', 'Contrôle de mana', 'Histoire des royaumes', 'Combat tactique', 'Étude dirigée'],
  ['Maîtrise des armes', 'Théorie des disciplines', 'Géographie d’Aetheris', 'Duel encadré', 'Éthique et lois'],
  ['Contrôle de mana', 'Créatures et bestiaire', 'Langues anciennes', 'Mobilité et esquive', 'Travaux pratiques'],
  ['Combat tactique', 'Histoire des royaumes', 'Alchimie appliquée', 'Défense et contre', 'Étude dirigée'],
  ['Fondamentaux de classe', 'Théorie des disciplines', 'Stratégie', 'Évaluation pratique', 'Conseil de classe']
];
const TIMES = ['08:00–09:00', '09:10–10:10', '10:20–11:20', '13:00–14:00', '14:10–15:10'];

function buildSchedule(seed = 0) {
  const dayNames = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'];
  return dayNames.map((day, index) => ({
    day,
    lessons: WEEKDAY_SUBJECTS[(index + seed) % WEEKDAY_SUBJECTS.length].map((subject, slot) => ({
      period: slot + 1, time: TIMES[slot], subject,
      room: 'Salle ' + (101 + ((seed * 7 + index * 5 + slot) % 24)),
      teacher: ['Prof. Alaric Voss', 'Maîtresse Lyra Sen', 'Prof. Maëron Dhal', 'Instructeur Roderic Valen', 'Prof. Selene Arkwright'][(seed + index + slot) % 5]
    }))
  }));
}

async function findAvailableSchool(player, requestedName = '') {
  const name = String(requestedName || '').trim();
  if (name) {
    const exact = await School.findOne({ where: { name: { [Op.like]: '%' + name + '%' } } });
    if (exact) return exact;
  }
  const schools = await School.findAll({ order: [['name', 'ASC']] });
  const sameRealm = schools.find(s => String(s.kingdomName || '').toLowerCase() === String(player.location || '').toLowerCase());
  return sameRealm || null;
}

async function enrollPlayer(player, requestedName = '') {
  const existing = await AcademyEnrollment.findByPk(player.whatsappId);
  if (existing) return { already: true, enrollment: existing };
  const school = await findAvailableSchool(player, requestedName);
  if (!school) return { error: 'Aucun établissement correspondant n’est disponible dans ce royaume. Précise le nom de l’académie et rends-toi à son accueil.' };
  const currentPlace = String(player.subLocation || '').toLowerCase();
  const schoolPlace = String(school.subLocation || school.name || '').toLowerCase();
  if (!currentPlace.includes(schoolPlace) && !schoolPlace.includes(currentPlace) && !currentPlace.includes(String(school.name || '').toLowerCase())) {
    return { error: 'Tu as trouvé ' + school.name + '. L’inscription doit être faite à son accueil (' + school.subLocation + '). Rends-toi d’abord sur place.' };
  }
  const year = Math.max(1, Math.min(5, Number(player.academicYear || 1)));
  const count = await AcademyEnrollment.count({ where: { schoolId: school.id, academicYear: year } });
  const classGroup = year + String.fromCharCode(65 + Math.floor(count / 24));
  const roomNumber = 'D-' + String(school.id).padStart(2, '0') + '-' + String(year).padStart(2, '0') + '-' + String(count + 1).padStart(3, '0');
  const schedule = buildSchedule((Number(school.id) + year) % WEEKDAY_SUBJECTS.length);
  const enrollment = await sequelize.transaction(async transaction => {
    const row = await AcademyEnrollment.create({
      playerWhatsappId: player.whatsappId, schoolId: school.id, schoolName: school.name,
      academicYear: year, classGroup, roomNumber, schedule
    }, { transaction });
    await player.update({ schoolName: school.name, academicYear: year, academicGrade: year, occupation: 'Élève', subLocation: school.subLocation || school.name }, { transaction });
    return row;
  });
  return { school, enrollment, already: false };
}

function formatSchedule(enrollment) {
  const schedule = enrollment.schedule || [];
  const lines = ['📚 *EMPLOI DU TEMPS — ' + enrollment.schoolName + '*', 'Année ' + enrollment.academicYear + ' • Classe ' + enrollment.classGroup, 'Chambre : ' + enrollment.roomNumber, ''];
  for (const day of schedule) {
    lines.push('*' + day.day + '*');
    for (const lesson of day.lessons || []) lines.push(lesson.time + ' — ' + lesson.subject + ' | ' + lesson.room + ' | ' + lesson.teacher);
    lines.push('');
  }
  lines.push('5 heures de cours par jour, du lundi au vendredi. Les horaires et affectations sont enregistrés dans ton dossier.');
  return lines.join('\n');
}

async function getEnrollment(player) {
  return AcademyEnrollment.findByPk(player.whatsappId);
}

async function getAcademyContext(player) {
  const enrollment = await getEnrollment(player);
  if (!enrollment) return 'STATUT ACADÉMIQUE : non inscrit. Ne prétends jamais que le joueur est élève. Pour une inscription, vérifie un établissement local et enregistre-la avec enrollPlayer.';
  return 'DOSSIER SCOLAIRE PERSISTANT : ' + enrollment.schoolName + ', année ' + enrollment.academicYear + ', classe ' + enrollment.classGroup + ', chambre ' + enrollment.roomNumber + '. Emploi du temps enregistré : ' + JSON.stringify(enrollment.schedule);
}

module.exports = { AcademyEnrollment, enrollPlayer, getEnrollment, formatSchedule, getAcademyContext, buildSchedule, findAvailableSchool };
