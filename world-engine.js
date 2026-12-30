const { DataTypes, Op } = require('sequelize');
const { sequelize, NPC, Kingdom, Conflict, WorldJournal, Item, Skill, School, safeFindOrCreate } = require('./database');

const Region = sequelize.define('WorldRegion', {
 key:{type:DataTypes.STRING,primaryKey:true}, name:DataTypes.STRING, climate:DataTypes.STRING,
 culture:DataTypes.TEXT, resources:DataTypes.TEXT, stability:{type:DataTypes.INTEGER,defaultValue:70},
 danger:{type:DataTypes.INTEGER,defaultValue:10}, lore:DataTypes.TEXT
});
const Location = sequelize.define('WorldLocation', {
 key:{type:DataTypes.STRING,primaryKey:true}, regionKey:DataTypes.STRING, name:DataTypes.STRING,
 kind:DataTypes.STRING, description:DataTypes.TEXT, services:DataTypes.TEXT, ownerFaction:DataTypes.STRING,
 population:{type:DataTypes.INTEGER,defaultValue:100}, prosperity:{type:DataTypes.INTEGER,defaultValue:50},
 security:{type:DataTypes.INTEGER,defaultValue:50}, discoveryLevel:{type:DataTypes.INTEGER,defaultValue:0}
});

// Canonical, persistent place catalogue used by movement resolution and scene context.
// A place stores its full hierarchy; aliases are normalized at lookup time.
const WorldPlace = sequelize.define('WorldPlace', {
 key:{type:DataTypes.STRING,primaryKey:true},
 name:{type:DataTypes.STRING,allowNull:false},
 aliases:{type:DataTypes.TEXT,defaultValue:'[]'},
 kingdom:{type:DataTypes.STRING},
 zone:{type:DataTypes.STRING},
 subLocation:{type:DataTypes.STRING},
 parentKey:{type:DataTypes.STRING},
 kind:{type:DataTypes.STRING,defaultValue:'place'},
 description:{type:DataTypes.TEXT}
});
const Faction = sequelize.define('WorldFaction', {
 key:{type:DataTypes.STRING,primaryKey:true}, name:DataTypes.STRING, ideology:DataTypes.TEXT,
 leader:DataTypes.STRING, treasury:{type:DataTypes.INTEGER,defaultValue:10000},
 influence:{type:DataTypes.INTEGER,defaultValue:30}, military:{type:DataTypes.INTEGER,defaultValue:20},
 legitimacy:{type:DataTypes.INTEGER,defaultValue:50}, territory:DataTypes.TEXT, agenda:DataTypes.TEXT
});
const NPCProfile = sequelize.define('NPCWorldProfile', {
 npcId:{type:DataTypes.INTEGER,primaryKey:true}, biography:DataTypes.TEXT, appearance:DataTypes.TEXT,
 voice:DataTypes.TEXT, values:DataTypes.TEXT, fears:DataTypes.TEXT, ambitions:DataTypes.TEXT,
 habits:DataTypes.TEXT, socialStyle:DataTypes.TEXT, professionDetail:DataTypes.TEXT,
 personalConflict:DataTypes.TEXT, reputation:DataTypes.TEXT
});
const NPCSocialLink = sequelize.define('NPCSocialLink', {
 id:{type:DataTypes.INTEGER,autoIncrement:true,primaryKey:true}, npcA:{type:DataTypes.INTEGER,allowNull:false},
 npcB:{type:DataTypes.INTEGER,allowNull:false}, relation:{type:DataTypes.STRING}, strength:{type:DataTypes.INTEGER,defaultValue:0},
 history:DataTypes.TEXT
});
const NPCMemory = sequelize.define('NPCMemory', {
 npcId:{type:DataTypes.INTEGER,primaryKey:true}, biography:DataTypes.TEXT, traits:DataTypes.TEXT,
 values:DataTypes.TEXT, fears:DataTypes.TEXT, goals:DataTypes.TEXT, secrets:DataTypes.TEXT,
 memories:DataTypes.TEXT, mood:{type:DataTypes.STRING,defaultValue:'neutre'},
 trust:{type:DataTypes.INTEGER,defaultValue:0}, stress:{type:DataTypes.INTEGER,defaultValue:10},
 wealth:{type:DataTypes.INTEGER,defaultValue:50}, health:{type:DataTypes.INTEGER,defaultValue:100},
 schedule:DataTypes.TEXT, lastSimulatedAt:DataTypes.DATE
});
const Event = sequelize.define('WorldEvent', {
 eventKey:{type:DataTypes.STRING,primaryKey:true}, title:DataTypes.STRING, category:DataTypes.STRING,
 locationKey:DataTypes.STRING, description:DataTypes.TEXT, status:{type:DataTypes.STRING,defaultValue:'active'},
 severity:{type:DataTypes.INTEGER,defaultValue:1}, startsAt:{type:DataTypes.DATE,defaultValue:DataTypes.NOW},
 endsAt:DataTypes.DATE, consequences:DataTypes.TEXT
});
const Market = sequelize.define('WorldMarket', {
 itemName:{type:DataTypes.STRING,primaryKey:true}, basePrice:DataTypes.INTEGER,
 currentPrice:DataTypes.INTEGER, supply:{type:DataTypes.INTEGER,defaultValue:100},
 demand:{type:DataTypes.INTEGER,defaultValue:100}, volatility:{type:DataTypes.FLOAT,defaultValue:0.05}
});
const Discipline = sequelize.define('PowerDiscipline', {
 key:{type:DataTypes.STRING,primaryKey:true}, name:DataTypes.STRING, source:DataTypes.STRING,
 philosophy:DataTypes.TEXT, strengths:DataTypes.TEXT, limits:DataTypes.TEXT, counters:DataTypes.TEXT
});
const Law = sequelize.define('PoliticalLaw', {
 lawKey:{type:DataTypes.STRING,primaryKey:true}, realm:DataTypes.STRING, title:DataTypes.STRING,
 description:DataTypes.TEXT, category:DataTypes.STRING, severity:DataTypes.INTEGER,
 active:{type:DataTypes.BOOLEAN,defaultValue:true}
});
const SocialOrder = sequelize.define('WorldSocialOrder', {
 key:{type:DataTypes.STRING,primaryKey:true}, realm:{type:DataTypes.STRING,defaultValue:'general'}, rank:DataTypes.INTEGER,
 name:DataTypes.STRING, description:DataTypes.TEXT, privileges:DataTypes.TEXT, duties:DataTypes.TEXT,
 mobility:DataTypes.TEXT
});
const Institution = sequelize.define('WorldInstitution', {
 key:{type:DataTypes.STRING,primaryKey:true}, realm:DataTypes.STRING, name:DataTypes.STRING,
 kind:DataTypes.STRING, specialty:DataTypes.TEXT, description:DataTypes.TEXT, admission:DataTypes.TEXT,
 authority:DataTypes.STRING
});
const RoyalCourt = sequelize.define('WorldRoyalCourt', {
 kingdomName:{type:DataTypes.STRING,primaryKey:true}, sovereignTitle:DataTypes.STRING,
 sovereignName:DataTypes.STRING, temperament:DataTypes.STRING, agenda:DataTypes.TEXT,
 treasury:{type:DataTypes.INTEGER,defaultValue:10000}, stability:{type:DataTypes.INTEGER,defaultValue:60},
 diplomacy:{type:DataTypes.TEXT,defaultValue:'{}'}, lastDecisionAt:DataTypes.DATE
});
const SchoolLife = sequelize.define('WorldSchoolLife', {
 schoolId:{type:DataTypes.INTEGER,primaryKey:true}, schoolName:DataTypes.STRING,
 kingdomName:DataTypes.STRING, prestige:{type:DataTypes.INTEGER,defaultValue:50},
 director:{type:DataTypes.STRING}, calendar:{type:DataTypes.TEXT,defaultValue:'{}'},
 activeEvent:{type:DataTypes.STRING}, rivalSchools:{type:DataTypes.TEXT,defaultValue:'[]'},
 studentCulture:DataTypes.TEXT, lastActivityAt:DataTypes.DATE
});
const json = v => { try{return JSON.parse(v||'[]')}catch{return []} };
const key = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_');
const FEATURES = [
'Identité, biographie et apparence propres à chaque PNJ','Traits de caractère, valeurs, peurs et ambitions','Secrets individuels et mémoire des interactions','Confiance, stress, humeur et réputation envers chaque joueur','Horaires, routines et déplacements des PNJ','Relations familiales, amitiés, rivalités et dettes','Rumeurs locales et témoins persistants','Métiers, revenus et niveau de vie des habitants','Régions avec climat, culture, ressources et danger','Lieux avec services, population, sécurité et prospérité','Sous-lieux et lieux secrets à découvrir','Factions avec idéologie, chef, trésor et agenda','Relations diplomatiques et rivalités de factions','Lois propres à chaque royaume','Justice, amendes, primes et emprisonnement','Impôts et dépenses publiques','Offre, demande et prix variables','Pénuries, surplus et inflation locale','Routes commerciales et taxes','Production, artisanat et métiers','Événements locaux persistants','Conséquences à long terme des événements','Chronique historique du monde','Saisons et météo régionale','Voyages avec étapes et rencontres','Exploration et découverte progressive','Disciplines de pouvoir documentées','Sources, coûts et limites des pouvoirs','Contres et compatibilités entre disciplines','Progression et transmission du savoir','Reliques avec histoire et résonance','Programmes et examens académiques','Clubs, guildes et contrats','Réputation et influence des organisations','Conflits, négociations et traités','Sièges, reconstruction et conséquences','Religions, fêtes et traditions','Gastronomie, faune et flore régionales','Écosystèmes et catastrophes','Archives et généalogies','Relations joueur-PNJ persistantes','Dialogues conditionnés par le vécu','Quêtes émergentes liées au monde','Commerce direct avec les habitants','Événements personnels des PNJ','Sauvegarde durable de l’état du monde'
];

function schoolUniform(school){
 const name=String(school.name||'').toLowerCase();
 if(name.includes('lame d')||name.includes('argent')){
  return 'UNIFORME OFFICIEL : veste bleu nuit structurée à liserés argent, chemise ivoire, cravate argent, pantalon ou jupe réglementaire bleu nuit, chaussures noires, insigne brodé de lame argentée sur la poitrine. Tous les élèves portent exactement cette tenue ; seules les distinctions de rang sont ajoutées en petit pin’s.';
 }
 if(name.includes('royale')||name.includes('elion')){
  return 'UNIFORME OFFICIEL : veste ivoire à bordures bleu royal et or, chemise blanche, cravate bleu profond, pantalon ou jupe bleu royal, chaussures noires, écusson impérial doré. Même coupe et mêmes couleurs pour tous les élèves.';
 }
 if(name.includes('ether')||name.includes('éther')){
  return 'UNIFORME OFFICIEL : veste graphite, lignes lumineuses cyan discrètes, chemise claire, pantalon sombre, bottines techniques et écusson hexagonal de l’Éther. Tenue identique pour tous les élèves.';
 }
 if(name.includes('ombre')){
  return 'UNIFORME OFFICIEL : uniforme anthracite ajusté, col haut, fines coutures violettes, ceinture noire et emblème discret de l’Ombre. Même tenue pour tous ; capes et accessoires personnels interdits pendant les cours.';
 }
 if(name.includes('elfique')||name.includes('sylva')){
  return 'UNIFORME OFFICIEL : tunique vert forêt et ivoire, mantelet vert profond, broderies végétales identiques, ceinture brune et insigne de feuille d’argent. Même tenue pour tous les élèves.';
 }
 return 'UNIFORME OFFICIEL : tenue académique commune inspirée de la spécialité de l’établissement, palette limitée à deux couleurs institutionnelles, veste ou tunique identique, pantalon ou jupe réglementaire, chaussures adaptées et écusson de l’école. Aucun élève ne porte une tenue totalement différente pendant les activités officielles.';
}

const capitalSubplaces={
 "Empire Impérial d'Elion":[
  {name:'Grand Place des Couronnes',kind:'place',description:'Vaste place pavée de pierre claire, fontaine monumentale, statues des empereurs et galeries marchandes sous arcades.'},
  {name:'Quartier des Maisons',kind:'district',description:'Rues élégantes, hôtels particuliers, jardins clos et demeures des grandes familles impériales.'}
 ],
 "Royaume de Valkyrr":[
  {name:'Dôme des Réacteurs',kind:'laboratory',description:'Immense dôme de métal et de verre traversé de conduits lumineux cyan, cœur énergétique de la cité.'},
  {name:'Campus des Ondes',kind:'academy',description:'Complexe universitaire techno-magique avec amphithéâtres, ateliers d’ingénierie et passerelles suspendues.'}
 ],
 "Gheno souterrain":[
  {name:'Taverne du Dernier Pacte',kind:'tavern',description:'Taverne enfouie sous la ville, lanternes rouges, tables de bois noir et alcôves pour les négociations discrètes.'},
  {name:'Passage des Contrebandiers',kind:'alley',description:'Réseau de ruelles souterraines humides, étals clandestins, portes dissimulées et symboles de factions.'}
 ],
 "Forêt de l'Éveil":[
  {name:'Clairière des Anciens',kind:'sacred_grove',description:'Clairière circulaire baignée de lumière verte, pierres gravées, fleurs lumineuses et arbre colossal.'},
  {name:'Sanctuaire des Racines',kind:'sanctuary',description:'Temple elfique vivant, architecture de bois blanc et de lianes, bassins d’eau argentée et racines sculptées.'}
 ],
 "Archipel des Murmures":[
  {name:'Quai des Brumes',kind:'port',description:'Vieux quai de pierre volcanique, navires aux voiles grises, lanternes suspendues et brume marine persistante.'},
  {name:'Phare des Marées',kind:'lighthouse',description:'Phare élancé construit sur un rocher battu par les vagues, lentille bleutée et escaliers en spirale.'}
 ],
 "Terres Bestiales":[
  {name:'Cercle des Totems',kind:'ceremonial_ground',description:'Arène naturelle de terre rouge entourée de totems sculptés, peaux tendues et feux rituels.'},
  {name:'Camp des Chasseurs',kind:'camp',description:'Campement de chasseurs sous de grandes peaux, trophées, abris de bois et palissades au bord de la jungle.'}
 ],
 "Bastion d'Orkh":[
  {name:'Arène de Fer',kind:'arena',description:'Arène massive creusée dans la roche rouge, gradins de fer, bannières de clans et chaînes décoratives.'},
  {name:'Forges de Fort-Sang',kind:'forge',description:'Ateliers brûlants, enclumes géantes, coulées de métal incandescent et cheminées fumantes.'}
 ],
 "Montagnes de Iron":[
  {name:'Forge Royale',kind:'forge',description:'Forge naine monumentale au cœur de la montagne, runes lumineuses, ponts métalliques et marteaux colossaux.'},
  {name:'Galerie des Cristaux',kind:'cavern',description:'Galerie souterraine constellée de cristaux bleus et dorés, rails miniers et passerelles de pierre.'}
 ],
 "Désert d'Ambre":[
  {name:'Grand Souk des Mirages',kind:'market',description:'Marché couvert de toiles ocre, tapis, épices, verreries, lanternes et mirages de chaleur au loin.'},
  {name:'Oasis Royale',kind:'oasis',description:'Palmeraie luxuriante autour d’un bassin turquoise, pavillons de grès doré et jardins ombragés.'}
 ],
 "Dominion Noir de Vharos":[
  {name:'Cour des Liches',kind:'fortress',description:'Cour austère de pierre noire, statues funéraires, bannières déchirées et lumière verdâtre.'},
  {name:'Nécropole des Cendres',kind:'graveyard',description:'Cimetière monumental sous un ciel cendreux, mausolées fissurés et brasiers froids.'}
 ],
 "Nécropolis":[
  {name:'Archives des Âmes',kind:'archive',description:'Bibliothèque funéraire infinie, rouleaux suspendus, vitraux pâles et milliers de lueurs flottantes.'},
  {name:'Place des Lanternes',kind:'square',description:'Place silencieuse bordée de lanternes bleues, statues voilées et canaux de brume.'}
 ],
 "L'Interstice":[
  {name:'Ravin des Âmes',kind:'rift',description:'Faille gigantesque entre des falaises flottantes, fragments de pierre suspendus et ciel déchiré.'},
  {name:'Pont des Fractures',kind:'bridge',description:'Pont ancien brisé en plusieurs segments au-dessus du vide, arches impossibles et éclats de lumière.'},
  {name:'Forêt des Béhérits',kind:'forbidden_forest',description:'Forêt déformée où poussent des arbres noirs et des cristaux rouges ; lieu canonique associé aux Apôtres.'},
  {name:'Tour de la Main',kind:'apostle_landmark',description:'Structure gigantesque de l’Interstice, explicitement liée aux Apôtres dans le canon d’Aetheris.'}
 ],
 "Cité de Verre":[
  {name:'Galerie des Reflets',kind:'gallery',description:'Galerie de cristal poli où les perspectives se multiplient, colonnes transparentes et reflets colorés.'},
  {name:'Jardin des Prismes',kind:'garden',description:'Jardin géométrique de fleurs cristallines, bassins miroirs et arbres translucides.'}
 ],
 "Royaume Céleste":[
  {name:'Terrasse des Nuages',kind:'terrace',description:'Terrasse suspendue au-dessus d’une mer de nuages, jardins blancs, ponts dorés et cascades vers le ciel.'},
  {name:'Cathédrale des Ailes',kind:'cathedral',description:'Cathédrale lumineuse aux arches immenses, vitraux irisés et statues d’anges protecteurs.'}
 ],
 "Abysse Inférieur":[
  {name:'Fosse des Pactes',kind:'ritual_site',description:'Amphithéâtre volcanique cerclé de runes rouges, chaînes anciennes et bassins de lave.'},
  {name:'Rempart des Flammes',kind:'fortress',description:'Muraille noire dressée au-dessus d’un fleuve de lave, tours démoniaques et portes bardées de métal.'}
 ],
 "Origine de l'Existence":[
  {name:'Observatoire du Temps',kind:'observatory',description:'Observatoire hors du temps, anneaux astronomiques flottants et constellations visibles dans toutes les directions.'},
  {name:'Autel de la Causalité',kind:'altar',description:'Autel immaculé au centre d’un espace infini, cercles runiques et filaments de lumière reliant les réalités.'}
 ],
 "Cité de l'Aube":[
  {name:'Jardin des Premières Lueurs',kind:'garden',description:'Jardin suspendu couvert de fleurs dorées, bassins rosés et lumière de lever de soleil éternel.'},
  {name:'Tour du Matin',kind:'tower',description:'Tour élancée de pierre ivoire et d’or, horloge solaire monumentale et balcons dominant la cité.'}
 ]
};

async function initializeWorldInternal(){
 for(const m of [Region,Location,WorldPlace,Faction,NPCMemory,NPCProfile,NPCSocialLink,Event,Market,Discipline,Law,SocialOrder,Institution,RoyalCourt,SchoolLife]) await m.sync();
 await require('./npc-autonomy').initializeNpcAutonomy();
 // Les continents et royaumes proviennent du catalogue historique du bot.
 const kingdoms = await Kingdom.findAll({order:[['continent','ASC'],['name','ASC']]});
 const byContinent = new Map();
 for(const kingdom of kingdoms){
   const continent=String(kingdom.continent||'Aetheria').trim();
   if(!byContinent.has(continent)) byContinent.set(continent,[]);
   byContinent.get(continent).push(kingdom);
 }
 for(const [continent,realmList] of byContinent){
   const regionKey=key(continent);
   const [region]=await safeFindOrCreate(Region,{where:{key:regionKey},defaults:{
     key:regionKey,name:continent,climate:'variable',culture:'Cultures et peuples des royaumes de '+continent,
     resources:JSON.stringify([]),stability:70,danger:25,
     lore:'Continent composé de '+realmList.length+' royaume(x): '+realmList.map(k=>k.name).join(', ')+'.'
   }});
   await region.update({lore:'Continent composé de '+realmList.length+' royaume(x): '+realmList.map(k=>k.name).join(', ')+'.'});
   for(const kingdom of realmList){
     const cityMatch=String(kingdom.description||'').match(/Villes\s*:\s*([^.]*)/i);
     const cities=cityMatch?cityMatch[1].split(',').map(v=>v.trim()).filter(Boolean):[];
     for(const city of cities){
       const cityKey=key(continent+'_'+kingdom.name+'_'+city);
       await safeFindOrCreate(Location,{where:{key:cityKey},defaults:{
         key:cityKey,regionKey,name:city,kind:'city',
         description:city+' est une ville du royaume '+kingdom.name+', sur le continent '+continent+'.',
         services:JSON.stringify(['commerce','vie locale','services du royaume']),
         ownerFaction:kingdom.name,population:1000,prosperity:50,security:50
       }});
       await safeFindOrCreate(WorldPlace,{where:{key:cityKey},defaults:{
         key:cityKey,name:city,aliases:JSON.stringify([city+' centre']),kingdom:kingdom.name,
         zone:city,subLocation:'Centre de '+city,kind:'city',
         description:city+' est une ville du royaume '+kingdom.name+' sur le continent '+continent+'.'
       }});
     }
     const capital=cities[0];
     for(const detail of (capitalSubplaces[kingdom.name]||[])){
       const detailKey=key(kingdom.name+'_'+capital+'_'+detail.name);
       await safeFindOrCreate(WorldPlace,{where:{key:detailKey},defaults:{
         key:detailKey,name:detail.name,aliases:JSON.stringify([detail.name+' '+capital]),
         kingdom:kingdom.name,zone:capital,subLocation:detail.name,parentKey:key(continent+'_'+kingdom.name+'_'+capital),
         kind:detail.kind,description:detail.description+' Lieu situé à '+capital+', dans '+kingdom.name+'.'
       }});
     }
   }
 }
 // Lieux emblématiques déjà présents dans le moteur, conservés comme sous-lieux.
 const places=[
 ['palais_elion','elion','Palais Impérial','palace','Siège de la Couronne et des audiences.',['audience','archives','cour']],
 ['place_marche','elion','Place du Marché','market','Artisans, négociants et voyageurs.',['commerce','rumeurs','artisanat']],
 ['lame_argent','elion','Académie de la Lame d’Argent','academy','Escrime de Mana, examens et clubs.',['cours','examens','clubs']],
 ['quartier_noble','elion','Quartier Noble','district','Demeures des maisons influentes.',['résidences','politique']],
 ['port_valkyrr','valkyrr','Port de Valkyrr','port','Chantiers navals, douanes et comptoirs.',['commerce','transport']],
 ['lycee_ether','valkyrr','Lycée de l’Éther','academy','Techno-magie et recherche.',['cours','laboratoires']],
 ['marche_noir','gheno','Marché Noir','market','Échanges clandestins et intermédiaires.',['commerce gris','informations']],
 ['catacombes','necropolis','Catacombes de Nécropolis','dungeon','Galeries funéraires et mémoires anciennes.',['exploration','reliques']],
 ['abysse','caelum','Abysse Inférieur','dungeon','Faille océanique instable.',['exploration','recherche']]
 ];
 for(const [k,r,n,t,d,s] of places) await safeFindOrCreate(Location,{where:{key:k},defaults:{key:k,regionKey:r,name:n,kind:t,description:d,services:JSON.stringify(s)}});

 // Seed canonical navigable places from the existing world catalogue without deleting or
 // overwriting player/world data. Every record keeps kingdom -> zone -> sub-location.
 const registerWorldPlace = async (entry) => {
   const placeKey=entry.key || key([entry.kingdom,entry.zone,entry.subLocation||entry.name].filter(Boolean).join('_'));
   const aliases=[...new Set([entry.name,...(entry.aliases||[])].map(v=>String(v||'').trim()).filter(Boolean))];
   const [row,created]=await safeFindOrCreate(WorldPlace,{where:{key:placeKey},defaults:{
     key:placeKey,name:entry.name,aliases:JSON.stringify(aliases),kingdom:entry.kingdom||null,
     zone:entry.zone||null,subLocation:entry.subLocation||entry.name,parentKey:entry.parentKey||null,
     kind:entry.kind||'place',description:entry.description||''
   }});
   if(!created){
     const oldAliases=(()=>{try{return JSON.parse(row.aliases||'[]')}catch{return []}})();
     await row.update({
       aliases:JSON.stringify([...new Set([...oldAliases,...aliases])]),
       kingdom:row.kingdom||entry.kingdom||null,zone:row.zone||entry.zone||null,
       subLocation:row.subLocation||entry.subLocation||entry.name,
       parentKey:row.parentKey||entry.parentKey||null,
       description:row.description||entry.description||''
     });
   }
   return row;
 };
 const knownRegions=await Region.findAll();
 for(const region of knownRegions){
   await registerWorldPlace({key:'region_'+region.key,name:region.name,aliases:[region.name],
     kind:'continent',description:region.lore||''});
 }
 const knownKingdoms=await Kingdom.findAll();
 for(const kingdom of knownKingdoms){
   const parentRegion=knownRegions.find(region=>String(region.name)===String(kingdom.continent));
   await registerWorldPlace({key:'kingdom_'+key(kingdom.name),name:kingdom.name,
     aliases:[kingdom.name],kingdom:kingdom.name,zone:'Centre-ville',subLocation:'Centre-ville',
     parentKey:parentRegion?'region_'+parentRegion.key:null,kind:'kingdom',
     description:kingdom.description||''});
 }
 const knownLocations=await Location.findAll();
 for(const place of knownLocations){
   const realm=place.ownerFaction||'';
   await registerWorldPlace({
     key:'atlas_'+place.key,name:place.name,aliases:[place.name],
     kingdom:realm,zone:place.kind==='city'?place.name:(realm||null),
     subLocation:place.kind==='city'?'Centre-ville':place.name,
     parentKey:place.kind==='city'?'kingdom_'+key(realm):null,
     kind:place.kind||'place',description:place.description||''
   });
 }
 const knownNPCs=await NPC.findAll();
 for(const npc of knownNPCs){
   if(!npc.subLocation) continue;
   const npcZone=npc.zone||'Centre-ville';
   const kingdomKey='kingdom_'+key(npc.location||'');
   const zoneKey='zone_'+key([npc.location,npcZone].join('_'));
   await registerWorldPlace({key:zoneKey,name:npcZone,aliases:[npcZone],
     kingdom:npc.location||'',zone:npcZone,subLocation:npcZone,parentKey:kingdomKey,
     kind:'zone',description:'Zone de '+(npc.location||'la région')+'.'});
   await registerWorldPlace({
     key:'scene_'+key([npc.location,npc.zone,npc.subLocation].join('_')),
     name:npc.subLocation,aliases:[npc.subLocation],
     kingdom:npc.location,zone:npcZone,subLocation:npc.subLocation,
     parentKey:zoneKey,kind:'npc_location',description:'Lieu de présence enregistré pour '+(npc.name||'un PNJ')+'.'
   });
 }
 const knownSchools=await School.findAll();
 for(const school of knownSchools){
   const schoolName=school.name;
   await registerWorldPlace({
     key:'school_'+key([school.kingdomName,schoolName].join('_')),
     name:schoolName,aliases:[schoolName],
     kingdom:school.kingdomName||'',zone:schoolName,subLocation:school.subLocation||schoolName,
     kind:'institution',description:school.description||''
   });
 }
 const capitalPlaces=[
   {name:'Poste de la Milice',aliases:['poste de milice','caserne','milice','poste militaire'],kingdom:'Empire Impérial d\'Elion',zone:'Centre-ville',subLocation:'Poste de la Milice',kind:'military'},
   {name:'Quais d’Eldoria',aliases:['quais','quai','port','zone portuaire','quais eldoria'],kingdom:'Empire Impérial d\'Elion',zone:'Quartier des Quais',subLocation:'Quais d’Eldoria',kind:'port'},
   {name:'Entrepôts du Quartier des Quais',aliases:['entrepots','entrepot','entrepots du port','entrepots des quais'],kingdom:'Empire Impérial d\'Elion',zone:'Quartier des Quais',subLocation:'Entrepôts du Quartier des Quais',kind:'warehouse'},
   {name:'Guilde des Aventuriers',aliases:['guilde','guilde des aventuriers'],kingdom:'Empire Impérial d\'Elion',zone:'Centre-ville',subLocation:'Guilde des Aventuriers',kind:'guild'},
   {name:'Guilde des Marchands',aliases:['guilde marchande','guilde des marchands'],kingdom:'Empire Impérial d\'Elion',zone:'Centre-ville',subLocation:'Guilde des Marchands',kind:'guild'},
   {name:'Marché Central',aliases:['marche','marche central','place du marche'],kingdom:'Empire Impérial d\'Elion',zone:'Centre-ville',subLocation:'Marché Central',kind:'market'},
   {name:'Hôpital',aliases:['hopital','infirmerie'],kingdom:'Empire Impérial d\'Elion',zone:'Centre-ville',subLocation:'Hôpital',kind:'hospital'}
 ];
 for(const place of capitalPlaces) await registerWorldPlace(place);
 const factions=[
 ['couronne','Couronne d’Elion','Ordre impérial et centralisation.','Impératrice',85000,85,90,78,'Maintenir la stabilité et contenir les maisons.'],
 ['maisons','Grandes Maisons','Autonomie nobiliaire et patrimoine.','Conseil des Maisons',62000,72,55,48,'Étendre leur influence à la Cour.'],
 ['ligue','Ligue des Guildes','Liberté contractuelle et innovation.','Premier Syndic',93000,80,65,72,'Sécuriser les routes commerciales.'],
 ['syndicat','Syndicat de Gheno','Secret et contrôle des échanges.','Courtier Gris',41000,68,45,35,'Étendre ses réseaux.'],
 ['veilleurs','Ordre des Veilleurs','Protection des morts et des archives.','Matriarche des Stèles',28000,54,40,80,'Protéger les sanctuaires.']
 ];
 for(const [k,n,i,l,t,inf,mil,leg,a] of factions) await safeFindOrCreate(Faction,{where:{key:k},defaults:{key:k,name:n,ideology:i,leader:l,treasury:t,influence:inf,military:mil,legitimacy:leg,agenda:a}});
 const powers=[
 ['ether','Éther','Énergie ambiante','Polyvalence et adaptation.','Surcharge et dépendance au milieu.','Silence éthérique.'],
 ['mana','Mana','Réserve intérieure','Contrôle et endurance.','Épuisement et capacité limitée.','Perturbation du flux.'],
 ['aura','Aura','Volonté incarnée','Renforcement et présence.','Émotions instables.','Dissipation.'],
 ['ombre','Arts de l’Ombre','Ombre et absence','Infiltration et mobilité.','Lumière révélatrice.','Détection et illumination.'],
 ['relique','Résonance des Reliques','Objets anciens','Effets singuliers et mémoire.','Compatibilité et dette.','Désaccord de résonance.']
 ];
 for(const [k,n,s,p,lim,c] of powers) await safeFindOrCreate(Discipline,{where:{key:k},defaults:{key:k,name:n,source:s,philosophy:p,limits:lim,counters:c}});
 const laws=[
 ['elion_magic','Empire Impérial d’Elion','Registre des arts','Les usages des arts à risque public sont encadrés par les autorités locales.','magie',3],
 ['elion_duel','Empire Impérial d’Elion','Duel reconnu','Un duel public doit être déclaré et ne peut impliquer de tiers non consentants.','justice',2],
 ['valkyrr_trade','Valkyrr','Charte des comptoirs','Les contrats marchands précisent quantité, qualité, délai et pénalités.','commerce',2],
 ['gheno_debt','Gheno souterrain','Loi des dettes','Les dettes reconnues engagent débiteur et garant selon les usages du quartier.','commerce',3],
 ['necropolis_rites','Nécropolis','Protection des stèles','Le déplacement d’une stèle exige l’accord des Veilleurs.','tradition',4]
 ];
 for(const [lawKey,realm,title,description,category,severity] of laws) await safeFindOrCreate(Law,{where:{lawKey},defaults:{lawKey,realm,title,description,category,severity}});


 // Dossiers politiques persistants : ils enrichissent les royaumes existants sans remplacer leur souverain.
 for(const kingdom of kingdoms){
   await safeFindOrCreate(RoyalCourt,{where:{kingdomName:kingdom.name},defaults:{
     kingdomName:kingdom.name,sovereignTitle:/empire/i.test(kingdom.name)?'Empereur ou Impératrice':'Souverain',
     sovereignName:kingdom.leader||'Dirigeant non renseigné',
     temperament:'À révéler par les décisions et les interactions du récit.',
     agenda:'Gouverner le royaume, préserver sa stabilité et défendre ses intérêts.',
     treasury:10000,stability:Math.max(0,Math.min(100,Number(kingdom.influence)||60)),
     diplomacy:JSON.stringify({alliances:[],rivalries:[],treaties:[]})
   }});
 }
 // Structure sociale de référence : les royaumes peuvent la modifier sans effacer le socle.
 const socialRanks=[
  [1,'Autorités souveraines','Couronnes, souverains et maisons régnantes.','Décision politique, terres et patronage.','Gouverner, protéger le territoire et rendre des comptes selon la constitution locale.','Succession, élection, conquête ou nomination selon le royaume.'],
  [2,'Haute noblesse et grandes lignées','Maisons anciennes, familles titrées et lignées reconnues.','Terres, titres, accès aux conseils et réseaux d’influence.','Service politique ou militaire, impôts et obligations de vassalité.','Héritage, mariage, mérite ou anoblissement.'],
  [3,'Ordres et autorités savantes','Clergés, archivistes, académies, maîtres et autorités du savoir.','Autorité rituelle, expertise, enseignement et conservation des archives.','Transmission, recherche, rites et responsabilité de leurs institutions.','Études, initiation, nomination ou reconnaissance.'],
  [4,'Corps militaires et protecteurs','Armées, gardes, milices, veilleurs et protecteurs assermentés.','Rang, solde, accès aux équipements et autorité dans leur juridiction.','Défense, maintien de l’ordre et respect de la chaîne de commandement.','Recrutement, formation, service ou mérite.'],
  [5,'Guildes, marchands et professions reconnues','Artisans, commerçants, navigateurs, bâtisseurs et guildes.','Droits commerciaux, ateliers, contrats et représentation professionnelle.','Taxes, normes de métier, contrats et contribution à la cité.','Apprentissage, capital, réputation ou admission en guilde.'],
  [6,'Citoyens et travailleurs','Habitants, cultivateurs, employés, familles et travailleurs indépendants.','Droits civils définis par le royaume et accès aux services communs.','Travail, impôts, règles locales et devoirs civiques.','Mobilité par le métier, les études, le service ou la fortune.'],
  [7,'Groupes marginalisés ou sans statut','Exilés, étrangers sans protection, débiteurs, bannis et populations discriminées.','Droits variables et souvent limités par les lois locales.','Respect des règles locales et obligations particulières éventuelles.','Régularisation, protection, réputation, rachat de dette ou changement de juridiction.']
 ];
 for(const [rank,name,description,privileges,duties,mobility] of socialRanks){
  const socialKey='general_'+rank;
  await safeFindOrCreate(SocialOrder,{where:{key:socialKey},defaults:{key:socialKey,realm:'general',rank,name,description,privileges,duties,mobility}});
 }
 // Les institutions sont reprises de la base officielle des académies et organisations.
 const schools=await School.findAll({order:[['kingdomName','ASC'],['name','ASC']]});
 for(const school of schools){
  const institutionKey=key((school.kingdomName||'monde')+'_'+school.name);
  await safeFindOrCreate(Institution,{where:{key:institutionKey},defaults:{
   key:institutionKey,realm:school.kingdomName||'inconnu',name:school.name,kind:'académie ou institution',
   specialty:school.specialty||'spécialité non documentée',description:school.description||'Institution reconnue dans son royaume.',
   admission:'Conditions définies par l’institution ; examens, recommandation ou recrutement selon sa nature.',
   authority:school.kingdomName||'autorité locale'
  }});
 }

 // Vie académique persistante pour CHAQUE école déjà enregistrée : aucune école n'est recréée.
 for(const school of schools){
   const existingStudents=await NPC.count({where:{location:school.kingdomName||'',role:{[Op.like]:'%élève%'}}});
   const [schoolLife]=await safeFindOrCreate(SchoolLife,{where:{schoolId:school.id},defaults:{
     schoolId:school.id,schoolName:school.name,kingdomName:school.kingdomName||'',
     prestige:50,director:null,
     calendar:JSON.stringify({matin:'cours théoriques et pratiques',apresMidi:'ateliers, entraînements et recherches',soir:'études personnelles et vie des dortoirs'}),
     activeEvent:null,rivalSchools:'[]',
     studentCulture:'Communauté académique avec rivalités, entraide, clubs et traditions propres à cet établissement.'
   }});
  const uniformText=schoolUniform(school);
  const activities='Activités ouvertes aux élèves : cours magistraux, travaux pratiques, entraînement encadré, duels officiels, clubs d’escrime, d’alchimie, de recherche, d’exploration et d’arts, examens, compétitions inter-classes, sorties, fêtes et projets collectifs. Le Bureau des Élèves est une institution étudiante puissante qui organise les événements, arbitre les différends et impose le règlement. Des groupes de fauteurs de troubles et rivalités existent aussi, sans que tous les élèves y participent.';
  const currentCulture=String(schoolLife.studentCulture||'');
  if(!currentCulture.includes('UNIFORME OFFICIEL')) {
    await schoolLife.update({studentCulture:[currentCulture,uniformText,activities].filter(Boolean).join('\\n')});
  }
 }
 // Chaque type de compétence existant devient une discipline consultable ; les techniques restent dans Skill.
 const skillTypes=await Skill.findAll({attributes:['type'],group:['type'],raw:true});
 for(const entry of skillTypes){
  const type=String(entry.type||'').trim();
  if(!type) continue;
  const disciplineKey='skill_'+key(type);
  await safeFindOrCreate(Discipline,{where:{key:disciplineKey},defaults:{
   key:disciplineKey,name:type,source:'Catalogue des techniques et compétences existantes',
   philosophy:'Discipline répertoriée dans le système de compétences ATR. Les techniques apprises et leurs coûts sont conservés dans le catalogue Skill.',
   strengths:'À déterminer à partir des techniques documentées de cette discipline.',
   limits:'Respecter les coûts, conditions et limites définis par chaque technique.',
   counters:'Aucun contre universel : dépend de la technique, de la situation et des règles déjà établies.'
  }});
 }

 const npcRows=await NPC.findAll({order:[['id','ASC']]});
 const choose=(arr,seed)=>arr[Math.abs(seed)%arr.length];
 const hash=(value)=>{let h=216.6136261;for(const ch of String(value||''))h=Math.imul(h^ch.charCodeAt(0),16777619);return h>>>0;};
 const valueSets={
   traits:['observateur','méfiant','patient','ambitieux','généreux','fier','ironique','discipliné','curieux','impulsif','prudent','loyal','indépendant','rêveur','calculateur'],
   values:['honneur','famille','liberté','savoir','richesse','justice','tradition','survie','foi','loyauté','reconnaissance','vengeance'],
   fears:['être oublié','perdre un proche','être trahi','échouer publiquement','perdre son statut','ne plus maîtriser son pouvoir','être enfermé','voir son foyer détruit'],
   goals:['protéger son entourage','gagner en influence','devenir maître de son art','réunir sa famille','découvrir un secret ancien','rembourser une dette','quitter son royaume','fonder une activité'],
   habits:['consulter les nouvelles au réveil','prendre un repas avec ses proches','s entraîner avant le travail','tenir un carnet personnel','observer les passants','visiter un lieu familier le soir'],
   voices:['voix grave et posée','débit rapide et nerveux','ton doux mais ferme','voix rauque et basse','parole précise et formelle','accent régional marqué'],
   conflicts:['un secret familial pèse sur ses décisions','une dette limite ses choix','une rivalité ancienne influence ses relations','il hésite entre ambition et loyauté','il protège une personne sans le révéler','il cherche à réparer une faute passée']
 };
 for(const n of npcRows){
   const seed=hash(n.id+':'+n.name), role=n.role||'habitant', spec=n.specialty||'aucune spécialité';
   const traits=[choose(valueSets.traits,seed),choose(valueSets.traits,seed>>>3),String(n.personality||'').trim()].filter(Boolean);
   const values=[choose(valueSets.values,seed>>>5),choose(valueSets.values,seed>>>8)];
   const fears=[choose(valueSets.fears,seed>>>11)];
   const goals=[choose(valueSets.goals,seed>>>14)];
   const appearance=n.description||'Apparence non documentée.';
   const biography=(n.description||n.name+' mène une vie encore peu connue.')+' Son métier de '+role.toLowerCase()+' et sa spécialité ('+spec+') influencent son quotidien dans '+(n.location||'son royaume')+'.';
   await safeFindOrCreate(NPCProfile,{where:{npcId:n.id},defaults:{
     npcId:n.id,biography,appearance,voice:choose(valueSets.voices,seed>>>17),
     values:JSON.stringify(values),fears:JSON.stringify(fears),ambitions:JSON.stringify(goals),
     habits:JSON.stringify([choose(valueSets.habits,seed>>>20),choose(valueSets.habits,seed>>>23)]),
     socialStyle:traits.join(', '),professionDetail:role+' — '+spec,
     personalConflict:choose(valueSets.conflicts,seed>>>26),reputation:JSON.stringify({public:50,local:50})
   }});
   await safeFindOrCreate(NPCMemory,{where:{npcId:n.id},defaults:{
     npcId:n.id,biography,traits:JSON.stringify(traits),values:JSON.stringify(values),fears:JSON.stringify(fears),
     goals:JSON.stringify(goals),secrets:'[]',memories:'[]',schedule:JSON.stringify({matin:'routine personnelle',midi:'travail ou études',soir:'vie sociale ou repos'})
   }});
 }
 // Liens sociaux persistants : les habitants d'un même lieu se connaissent.
 const groups=new Map();
 for(const n of npcRows){const k=String(n.location||'inconnu');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(n);}
 for(const group of groups.values()){
   for(let i=0;i<group.length-1;i++){
     const a=group[i],b=group[i+1];
     const relation=choose(['collègues','connaissances','amis','rivaux','voisins','membres du même cercle'],hash(a.id+':'+b.id));
     await safeFindOrCreate(NPCSocialLink,{where:{npcA:a.id,npcB:b.id},defaults:{
       npcA:a.id,npcB:b.id,relation,strength:20+(hash(b.id+':'+a.id)%61),
       history:'Se connaissent parce qu’ils vivent ou travaillent dans le même lieu.'
     }});
   }
 }
 console.log('[WORLD] Atlas historique synchronisé:',byContinent.size,'continents,',kingdoms.length,'royaumes,',await Location.count(),'lieux,',npcRows.length,'PNJ individualisés.');
 // Le moteur autonome était défini mais aucun ordonnanceur ne l'appelait : lancer une simulation
 // au démarrage puis toutes les six heures, sans bloquer le processus WhatsApp.
 try { await tickWorldInternal(); } catch(error) { console.error('[WORLD] Première simulation différée:',error?.message||error); }
 if(!global.__atrWorldSimulationTimer){
   global.__atrWorldSimulationTimer=setInterval(()=>tickWorld().catch(error=>console.error('[WORLD] Simulation échouée:',error?.message||error)),6*60*60*1000);
   if(typeof global.__atrWorldSimulationTimer.unref==='function') global.__atrWorldSimulationTimer.unref();
 }
}
async function rememberNPC(npcId,entry,type='interaction'){
 if(!npcId||!entry)return; const [m]=await safeFindOrCreate(NPCMemory,{where:{npcId},defaults:{npcId}});
 const memories=json(m.memories); memories.push({type,entry:String(entry).slice(0,400),at:new Date().toISOString()});
 await m.update({memories:JSON.stringify(memories.slice(-40))});
}
async function snapshot(place=''){
 const where={}; // Include the full atlas; the AI can select the current region from it.
 const [regions,locations,factions,events,conflicts,laws,disciplines,kingdoms,socialOrders,institutions]=await Promise.all([Region.findAll(),Location.findAll({where,order:[['name','ASC']]}),Faction.findAll({order:[['influence','DESC']]}),Event.findAll({where:{status:'active'},limit:8}),Conflict.findAll({where:{status:'active'},limit:8}),Law.findAll({where:{active:true},limit:30}),Discipline.findAll({order:[['name','ASC']]}),Kingdom.findAll({order:[['continent','ASC'],['name','ASC']]}),SocialOrder.findAll({where:{realm:'general'},order:[['rank','ASC']]}),Institution.findAll({order:[['realm','ASC'],['name','ASC']]})]);
 return {regions,locations,factions,events,conflicts,laws,disciplines,kingdoms,socialOrders,institutions,featureCount:FEATURES.length};
}
async function worldContext(place=''){
 const currentKingdom=await Kingdom.findOne({where:{name:place}});
 const matchingPlace=currentKingdom?null:await Location.findOne({where:{name:place}});
 const matchingSchool=currentKingdom?null:await School.findOne({where:{name:place}});
 const relevantRealm=currentKingdom?.name||matchingPlace?.ownerFaction||matchingSchool?.kingdomName||place;
 const regionKey=currentKingdom?key(currentKingdom.continent||'Aetheria'):(matchingPlace?.regionKey||key(place||''));
 const region=await Region.findOne({where:{key:regionKey}});
 const [locations,factions,events,conflicts,laws,disciplines,kingdoms,socialOrders,institutions,royalCourt,schoolLives,skillGroups,techniques]=await Promise.all([
  Location.findAll({where:{[Op.or]:[{ownerFaction:relevantRealm},{regionKey}]},order:[['kind','ASC'],['name','ASC']],limit:18}),
  Faction.findAll({order:[['influence','DESC']],limit:6}),
  Event.findAll({where:{status:'active'},limit:8,order:[['severity','DESC'],['createdAt','DESC']]}),
  Conflict.findAll({where:{status:'active'},limit:4}),
  Law.findAll({where:{active:true,[Op.or]:[{realm:relevantRealm},{realm:'general'}]},limit:8}),
  Discipline.findAll({order:[['name','ASC']],limit:12}),
  Kingdom.findAll({where:currentKingdom?{name:currentKingdom.name}:(region?{continent:region.name}:{name:relevantRealm}),order:[['name','ASC']],limit:8}),
  SocialOrder.findAll({where:{realm:'general'},order:[['rank','ASC']],limit:7}),
  Institution.findAll({where:{realm:relevantRealm},order:[['name','ASC']],limit:8}),
  RoyalCourt.findAll({where:{kingdomName:relevantRealm}}),
  SchoolLife.findAll({where:{kingdomName:relevantRealm},order:[['prestige','DESC'],['schoolName','ASC']],limit:8}),
  Skill.findAll({attributes:['type'],group:['type'],raw:true}),
  Skill.findAll({attributes:['name','description','type','manaCost'],order:[['type','ASC'],['name','ASC']],limit:12})
 ]);
 const lines=['CONTEXTE LOCAL DU MONDE ATR — priorité au lieu actuel'];
 if(region)lines.push('CONTINENT '+region.name+': '+region.climate+', stabilité '+region.stability+'/100, danger '+region.danger+'/100. '+region.lore);
 if(currentKingdom)lines.push('ROYAUME '+currentKingdom.name+' | Dirigeant: '+(currentKingdom.leader||'inconnu')+' | Statut: '+currentKingdom.status+'. '+String(currentKingdom.description||'').slice(0,350));
 else if(matchingPlace)lines.push('LIEU '+matchingPlace.name+': '+matchingPlace.description);
 for(const k of kingdoms)if(k.id!==currentKingdom?.id)lines.push('ROYAUME VOISIN '+k.name+' ('+(k.continent||'inconnu')+'): '+String(k.description||'').slice(0,160));
 for(const l of locations)lines.push('LIEU '+l.name+' ('+l.kind+'): '+String(l.description||'').slice(0,180)+' Services: '+json(l.services).slice(0,5).join(', ')+'.');
 for(const f of factions)lines.push('FACTION '+f.name+': chef '+f.leader+', influence '+f.influence+', légitimité '+f.legitimacy+'. '+String(f.ideology||'').slice(0,140));
 for(const e of events)lines.push('ÉVÉNEMENT '+e.title+': '+String(e.description||'').slice(0,220));
 for(const c of conflicts)lines.push('CONFLIT '+c.title+': '+String(c.description||'').slice(0,220));
 for(const l of laws)lines.push('LOI '+l.realm+' — '+l.title+': '+String(l.description||'').slice(0,180));
 for(const d of disciplines)lines.push('DISCIPLINE '+d.name+' ('+d.source+'): '+String(d.philosophy||'').slice(0,140)+' Limites: '+String(d.limits||'').slice(0,100)+' Contres: '+String(d.counters||'').slice(0,100));
 for(const rank of socialOrders)lines.push('ORDRE SOCIAL '+rank.name+': '+String(rank.description||'').slice(0,130)+' Privilèges: '+String(rank.privileges||'').slice(0,100)+' Devoirs: '+String(rank.duties||'').slice(0,100));
 for(const institution of institutions)lines.push('INSTITUTION '+institution.name+' — '+institution.specialty+'. '+String(institution.description||'').slice(0,180));
 for(const court of royalCourt)lines.push('COUR '+court.kingdomName+' | '+(court.sovereignTitle||'Souverain')+': '+(court.sovereignName||'inconnu')+' | stabilité '+court.stability+'/100 | agenda: '+String(court.agenda||'').slice(0,180)+' | tempérament: '+String(court.temperament||'').slice(0,120));
 for(const school of schoolLives)lines.push('VIE ACADÉMIQUE '+school.schoolName+' ('+school.kingdomName+') | prestige '+school.prestige+'/100 | direction: '+(school.director||'non renseignée')+' | événement: '+(school.activeEvent||'aucun événement majeur déclaré')+' | calendrier: '+String(school.calendar||'{}').slice(0,220)+' | culture: '+String(school.studentCulture||'').slice(0,180));
 lines.push('COHÉRENCE SCOLAIRE : dans une même école, tous les élèves portent le même uniforme officiel décrit dans VIE ACADÉMIQUE. Ne change jamais les couleurs, la coupe ou l’insigne d’un élève à l’autre. Les différences de rang peuvent être de petits insignes ; les élèves turbulents peuvent porter leur uniforme négligemment, mais restent dans la même tenue réglementaire.');
 lines.push('VIE ÉTUDIANTE : l’académie n’est pas uniquement un lieu de cours. Les élèves peuvent participer aux clubs, entraînements, examens, duels encadrés, compétitions, recherches, fêtes, réunions du Bureau des Élèves et intrigues entre groupes. Fais intervenir les PNJ réellement présents, sans téléporter des personnages d’autres lieux.');
 lines.push('PRÉSENCE DES PNJ : les personnages physiquement présents sont exclusivement ceux du bloc PNJ RÉELLEMENT PRÉSENTS EN BASE DE DONNÉES fourni séparément. Les PNJ connus ailleurs dans le royaume ne sont pas présents dans cette scène.');
 lines.push('CATÉGORIES DE TECHNIQUES: '+skillGroups.map(x=>x.type).filter(Boolean).join(', '));
 for(const t of techniques)lines.push('TECHNIQUE ['+(t.type||'non classée')+'] '+t.name+' — '+(t.manaCost??0)+' mana. '+String(t.description||'').slice(0,120));
 return lines.join('\n').slice(0,10000);
}
async function tickWorldInternal(){
 const npcRows=await NPC.findAll({limit:1000});
 const haveProfile=new Set((await NPCProfile.findAll({attributes:['npcId'],raw:true})).map(r=>Number(r.npcId)));
 const haveMemory=new Set((await NPCMemory.findAll({attributes:['npcId'],raw:true})).map(r=>Number(r.npcId)));
 for(const n of npcRows){
   if(haveProfile.has(Number(n.id))&&haveMemory.has(Number(n.id))) continue;
   const seed=String(n.id)+':'+String(n.name); const h=seed.split('').reduce((a,ch)=>Math.imul(a^ch.charCodeAt(0),16777619)>>>0,2166136261);
   const [profile]=await safeFindOrCreate(NPCProfile,{where:{npcId:n.id},defaults:{npcId:n.id,biography:(n.description||'Histoire encore inconnue.')+' Métier: '+(n.role||'habitant')+'. Spécialité: '+(n.specialty||'aucune')+'.',appearance:n.description||'Apparence non documentée.',voice:['voix posée','ton nerveux','parole douce','voix grave','ton formel'][h%5],values:JSON.stringify(['famille','survie','honneur'].slice(0,1+(h%3))),fears:JSON.stringify(['être trahi','perdre un proche'].slice(0,1+(h%2))),ambitions:JSON.stringify(['protéger son entourage','gagner en influence']),habits:JSON.stringify(['observer les passants','tenir un carnet']),socialStyle:['réservé','curieux','fier','patient','méfiant'][h%5],professionDetail:(n.role||'habitant')+' — '+(n.specialty||'sans spécialité'),personalConflict:'Une difficulté personnelle influence ses décisions.'}});
   await safeFindOrCreate(NPCMemory,{where:{npcId:n.id},defaults:{npcId:n.id,biography:profile.biography,traits:JSON.stringify([profile.socialStyle,n.role||'habitant']),values:profile.values,fears:profile.fears,goals:profile.ambitions,secrets:'[]',memories:'[]'}});
 }

 const now=new Date();
 // Les cours et la politique évoluent à un rythme journalier, pas à chaque message RP.
 const courts=await RoyalCourt.findAll();
 for(const court of courts){
   const last=court.lastDecisionAt?new Date(court.lastDecisionAt):null;
   if(!last||now.getTime()-last.getTime()>=24*60*60*1000){
     const stability=Math.max(0,Math.min(100,Number(court.stability||50)+(Math.random()<0.18?1:Math.random()<0.12?-1:0)));
     const treasury=Math.max(0,Number(court.treasury||0)+Math.max(5,Math.round(stability*0.2)));
     await court.update({stability,treasury,lastDecisionAt:now});
   }
 }
 const schoolRows=await SchoolLife.findAll();
 for(const school of schoolRows){
   const last=school.lastActivityAt?new Date(school.lastActivityAt):null;
   if(!last||now.getTime()-last.getTime()>=24*60*60*1000){
     const prestige=Math.max(0,Math.min(100,Number(school.prestige||50)+(Math.random()<0.12?1:Math.random()<0.08?-1:0)));
     const events=['Semaine de contrôles','Conférence d’un maître invité','Tournoi inter-classes','Recherche en laboratoire','Cérémonie académique'];
     const activeEvent=Math.random()<0.22?events[Math.floor(Math.random()*events.length)]:school.activeEvent;
     await school.update({prestige,activeEvent,lastActivityAt:now});
   }
 }
 const memories=await NPCMemory.findAll({limit:200});
 for(const m of memories){const stress=Math.max(0,Math.min(100,m.stress+(Math.random()<.12?2:Math.random()<.18?-2:0)));await m.update({stress,mood:stress>75?'tendu':stress<20?'serein':m.mood,lastSimulatedAt:now});}
 const markets=await Market.findAll({limit:200});
 for(const m of markets){const pressure=(m.demand-m.supply)/Math.max(20,m.supply);const next=Math.max(1,Math.round(m.currentPrice*(1+pressure*.02+(Math.random()-.5)*.04)));await m.update({currentPrice:next});}
 const regions=await Region.findAll();
 for(const r of regions){
   const localEvents=await Event.count({where:{status:'active',locationKey:{[Op.like]:r.key+'%'}}});
   const stability=Math.max(0,Math.min(100,r.stability+(localEvents>2?-1:Math.random()<.2?1:0)));
   await r.update({stability});
 }
 const places=await Location.findAll();
 for(const p of places){
   const prosperity=Math.max(0,Math.min(100,p.prosperity+(Math.random()<.12?1:Math.random()<.1?-1:0)));
   const security=Math.max(0,Math.min(100,p.security+(Math.random()<.08?1:Math.random()<.08?-1:0)));
   await p.update({prosperity,security});
 }
 const factions=await Faction.findAll();
 for(const f of factions){
   const income=Math.max(5,Math.round(f.influence*.15));
   const treasury=Math.max(0,f.treasury+income-Math.round(f.military*.08));
   // WorldFaction.legitimacy is an INTEGER column in PostgreSQL.
  // Keep the slow drift but persist only whole numbers to avoid invalid input such as 78.1.
  const legitimacy=Math.max(0,Math.min(100,Math.round(Number(f.legitimacy||0)+(treasury>f.treasury?0.1:-0.1))));
   await f.update({treasury,legitimacy});
 }
 await Event.update({status:'resolved'},{where:{status:'active',endsAt:{[Op.lt]:now}}});
 if(Math.random()<.1){const places=await Location.findAll({limit:30});if(places.length){const p=places[Math.floor(Math.random()*places.length)];const title='Incident local à '+p.name;const eventKey=key(title)+'_'+Date.now();await Event.create({eventKey,title,category:'local',locationKey:p.key,description:'Un événement perturbe temporairement la vie quotidienne de '+p.name+'.',severity:2,consequences:JSON.stringify([{location:p.name}])});await WorldJournal.create({entry:title,importance:2,category:'world_event'});}}
 await require('./npc-autonomy').simulateNpcAutonomy({limit:1000});
}
async function marketQuote(name){const item=await Item.findOne({where:{name:{[Op.like]:'%'+name+'%'}}});if(!item)return null;const [m]=await safeFindOrCreate(Market,{where:{itemName:item.name},defaults:{itemName:item.name,basePrice:item.price||10,currentPrice:item.price||10}});return {name:item.name,price:m.currentPrice,supply:m.supply,demand:m.demand};}

function normalizePlaceText(value=''){
 return String(value||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\\s+/g,' ');
}
async function resolveWorldPlace(query, currentPlayer={}){
 const target=normalizePlaceText(query);
 if(!target) return null;
 const rows=await WorldPlace.findAll();
 let best=null,bestScore=0;
 for(const row of rows){
   const aliases=(()=>{try{return JSON.parse(row.aliases||'[]')}catch{return []}})();
   for(const alias of [row.name,...aliases]){
     const candidate=normalizePlaceText(alias);
     if(!candidate) continue;
     let score=0;
     if(target===candidate) score=120+candidate.length;
     else if(target.includes(candidate)) score=90+candidate.length;
     else if(candidate.includes(target)&&target.length>=4) score=70+target.length;
     else {
       const words=candidate.split(' ').filter(x=>x.length>=4);
       const matched=words.filter(x=>target.includes(x));
       if(words.length&&matched.length===words.length) score=55+matched.length*5;
     }
     const sameRealm=normalizePlaceText(row.kingdom)===normalizePlaceText(currentPlayer.location);
     const sameZone=normalizePlaceText(row.zone)===normalizePlaceText(currentPlayer.zone);
     if(sameRealm) score+=12;
     if(sameZone) score+=5;
     if(score>bestScore){best=row;bestScore=score;}
   }
 }
 if(!best||bestScore<70) return null;
 const sameRealmName=normalizePlaceText(best.kingdom).includes('elion')&&normalizePlaceText(currentPlayer.location).includes('elion');
 return {location:sameRealmName?currentPlayer.location:(best.kingdom||currentPlayer.location),zone:best.zone||currentPlayer.zone||'Centre-ville',
   subLocation:best.subLocation||best.name,anchor:best.name,source:'world-place-catalogue',matchScore:bestScore};
}
// Initialisation et simulation écrivent les mêmes lignes : les lancer en parallèle provoquait
// des validations concurrentes. Une seule exécution à la fois.
let initPromise=null;
let tickPromise=null;
function initializeWorld(){
  if(!initPromise) initPromise=initializeWorldInternal().catch(error=>{ initPromise=null; throw error; });
  return initPromise;
}
async function tickWorld(){
  if(initPromise) await initPromise.catch(()=>{});
  if(!tickPromise) tickPromise=tickWorldInternal().finally(()=>{ tickPromise=null; });
  return tickPromise;
}
module.exports={initializeWorld,rememberNPC,snapshot,worldContext,tickWorld,marketQuote,FEATURES,Region,Location,WorldPlace,resolveWorldPlace,Faction,NPCMemory,NPCProfile,NPCSocialLink,Event,Market,Discipline,Law,SocialOrder,Institution,RoyalCourt,SchoolLife};
