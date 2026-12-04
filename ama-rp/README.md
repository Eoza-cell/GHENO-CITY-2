# AMA-RP

AMA is an African-themed WhatsApp roleplay guide integrated into the GHENO-CITY-2 codebase on its own branch.

## Current implementation

- Baileys message interception before the legacy ATR command handler.
- Separate Sequelize models: `AmaPlayer`, `AmaRegistration`, `AmaChatSession`.
- Private character creation wizard: gender, age (13–95), country/origin, African name or nickname.
- Random one-time access code stored as a salted scrypt hash.
- Private `.ID` and `.map`; group-aware `.kingdom`; `.menu`, `.AMA`, `.world`.
- Text-only AMA conversation after the initial greeting.
- Optional GIF assets with text fallback.

## Commands

| Command | Behaviour |
| --- | --- |
| `.AMA` | Starts an AMA conversation in the current chat |
| `.menu` | Shows the command menu |
| `.ID` | Private profile lookup or account recovery |
| `.create` | Starts private character registration |
| `.map` | Private detailed player location |
| `.kingdom` | Displays the kingdom assigned to the current group, or the player's kingdom in private |
| `.world` | Displays the player's current Empire chapter |\n| `.world next` | Unlocks the next configured chapter for that player |

Use `.cancel` during registration or login to cancel the current flow.

## World configuration

Copy `world-config.example.json` to `world-config.json`, then enter the creator's canonical lore, all five kingdom names, rulers, districts and descriptions. Map each WhatsApp group JID to a kingdom ID in `groups`. Do not invent lore or use the example placeholders as final world data.

## Media assets

Place these optional files in `assets/ama/`:

- `intro.gif` — first AMA greeting only
- `menu.gif` — menu
- `world.gif` — empire chronicle
- `kingdom-<kingdom-id>.gif` — one GIF per kingdom

When a file is absent, AMA sends its text caption instead. GIFs are sent as WhatsApp GIF-playback video messages.

## Render deployment safety

Deploy this branch as its own Render service. Use a **dedicated PostgreSQL database** for this service; do not point it at the live ATR database. The existing Baileys auth table is shared by the legacy code, so sharing the production database can cause WhatsApp session conflicts or cross-project data changes.

Only one running service may use a given WhatsApp account/session at a time. Stop the ATR service before connecting AMA with the same WhatsApp number, or use a separate WhatsApp account for AMA.

Keep the existing start command and set the required WhatsApp environment variables in Render. Configure the AI provider variables supported by the inherited `ai-utils.js`. Never commit pairing codes, auth credentials or API keys.
