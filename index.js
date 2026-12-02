require('dotenv').config();
const http = require('http');
const { Client, GatewayIntentBits, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const fs = require('fs');

// Ensure the data directory exists for the Render persistent disk
if (!fs.existsSync('./data')) {
    fs.mkdirSync('./data', { recursive: true });
}

// ---------- Health Check Server for Render ----------
const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Bot is running!\n');
});
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Health check server listening on port ${PORT}`);
});
// -----------------------------------------------

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers
    ]
});

const STORAGE_CHANNEL_ID = process.env.IMAGE_STORAGE_CHANNEL;
const OWNER_ID = '1073592282122571947';

// ---------- Hardcoded Config ----------
const ALLOWED_SERVER = '1487148456815362309';
const STATUS_CHANNEL = '1568573241952305162';
const ANNOUNCE_CHANNEL = '1568292406288318656';
const POSTSET_CHANNEL = '1568292457794240522';
const LB_ROLE_ID = '1512368957728886794';
const REFEREE_ROLE = '1512349831908032512';

// ---------- Access system ----------
const AUTH_FILE = './data/authorizedUsers.json';
let authData = { perms: [], servers: {} };

function loadAuthorizedUsers() {
    try {
        const raw = fs.readFileSync(AUTH_FILE, 'utf8');
        const data = JSON.parse(raw);
        if (Array.isArray(data)) {
            authData = { perms: [...data], servers: {} };
            saveAuthorizedUsers();
        } else if (data && typeof data === 'object') {
            authData = {
                perms: Array.isArray(data.perms) ? data.perms : [],
                servers: (data.servers && typeof data.servers === 'object') ? data.servers : {}
            };
        } else throw new Error('Invalid');
    } catch (err) {
        authData = { perms: [OWNER_ID], servers: {} };
        saveAuthorizedUsers();
    }
    if (!authData.perms.includes(OWNER_ID)) {
        authData.perms.push(OWNER_ID);
        saveAuthorizedUsers();
    }
}
function saveAuthorizedUsers() { fs.writeFileSync(AUTH_FILE, JSON.stringify(authData, null, 2)); }
function hasPerm(userId) { return userId === OWNER_ID || authData.perms.includes(userId); }
function hasServerAccess(userId, serverId) {
    if (hasPerm(userId)) return true;
    if (!serverId) return false;
    return (authData.servers[serverId] || []).includes(userId);
}

// ---------- Master Leaderboard Data ----------
const DATA_FILE = './data/masterLeaderboardData.json';
let masterData = { ranks: [], boards: [] };

const emptyRank = () => ({
    userId: null, robloxUsername: null, stageText: null, imageURL: null,
    region: null, country: null, status: 'Challengeable', wins: '0', losses: '0',
    loaExpiresAt: null, cdExpiresAt: null
});

function saveData() { fs.writeFileSync(DATA_FILE, JSON.stringify(masterData, null, 2)); }

function loadData() {
    try {
        const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        masterData = raw;
        while (masterData.ranks.length < 70) masterData.ranks.push(emptyRank());
    } catch {
        console.log('❌ masterLeaderboardData.json not found. Please create it.');
        masterData = { ranks: Array.from({ length: 70 }, () => emptyRank()), boards: [] };
    }
}

// ---------- Active Sets & Status ----------
const CONFIG_FILE = './data/config.json';
let activeSets = {};
let statusMessageId = null;

function loadConfig() {
    try {
        const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
        activeSets = data.activeSets || {};
        statusMessageId = data.statusMessageId || null;
    } catch {
        activeSets = {};
        statusMessageId = null;
    }
}
function saveConfig() {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify({ activeSets, statusMessageId }, null, 2));
}

// ---------- Saved Leaderboards ----------
const SAVED_FILE = './data/savedLeaderboards.json';
let savedLeaderboards = {};
function loadSaved() {
    try { savedLeaderboards = JSON.parse(fs.readFileSync(SAVED_FILE, 'utf8')); }
    catch { savedLeaderboards = {}; }
}
function saveSaved() { fs.writeFileSync(SAVED_FILE, JSON.stringify(savedLeaderboards, null, 2)); }
function generateCode() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code;
    do {
        code = '';
        for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
    } while (savedLeaderboards[code]);
    return code;
}

loadAuthorizedUsers();
loadData();
loadConfig();
loadSaved();

// ---------- Image Storage ----------
async function storeImagePermanently(attachment) {
    if (!STORAGE_CHANNEL_ID) return null;
    try {
        const channel = await client.channels.fetch(STORAGE_CHANNEL_ID);
        const msg = await channel.send({ files: [{ attachment: attachment.url, name: attachment.name }] });
        return msg.attachments.first()?.url || null;
    } catch (err) { console.error('Store image failed:', err); return null; }
}

// ---------- Helpers ----------
function parseRobloxEntry(raw) {
    if (!raw) return { displayName: null, profileUrl: null };
    const match = raw.match(/^\[(.+?)\]\((https?:\/\/.+)\)$/);
    if (match) return { displayName: match[1], profileUrl: match[2] };
    return { displayName: raw, profileUrl: null };
}

function parseTime(str) {
    const match = str.toLowerCase().trim().match(/^(\d+)([hd])$/);
    if (!match) return null;
    const val = parseInt(match[1]);
    let ms = val * 3600000;
    if (match[2] === 'd') ms *= 24;
    if (ms > 14 * 86400000) return null;
    if (ms <= 0) return null;
    return ms;
}

// ---------- Global Board Refresh (OPTIMIZED) ----------
async function refreshAllBoards() {
    const promises = masterData.boards.map(async (board) => {
        try {
            const channel = await client.channels.fetch(board.channelId).catch(() => null);
            if (!channel) return;
            
            const chunk = masterData.ranks.slice(board.start - 1, board.start + 9);
            const embeds = buildEmbeds(chunk, board.start);
            
            try {
                const msg = await channel.messages.fetch(board.messageId);
                await msg.edit({ embeds });
            } catch {
                const newMsg = await channel.send({ embeds });
                board.messageId = newMsg.id;
            }
        } catch (err) { console.error(`Auto-refresh board failed for ${board.channelId}:`, err); }
    });
    await Promise.all(promises);
    saveData();
}

// ---------- Message Cleaner (Status Channel Only) ----------
async function clearStatusMessages(channel) {
    try {
        const messages = await channel.messages.fetch({ limit: 20 });
        const botMsgs = messages.filter(m => m.author.id === client.user.id);
        for (const m of botMsgs.values()) {
            await m.delete().catch(() => {});
        }
    } catch (err) { console.error('Failed to clear status messages:', err); }
}

// ---------- Status Message Updater ----------
async function updateStatusMessage() {
    const now = Date.now();
    const loaArray = [];
    const cdArray = [];
    const challengeArray = [];
    let boardNeedsRefresh = false;

    for (let i = 0; i < masterData.ranks.length; i++) {
        const r = masterData.ranks[i];
        if (!r.userId) continue;
        const rankNum = i + 1;
        
        if (r.loaExpiresAt) {
            if (r.loaExpiresAt > now) {
                loaArray.push({ text: `<@${r.userId}> #${rankNum} - Expire <t:${Math.floor(r.loaExpiresAt/1000)}:R>`, time: r.loaExpiresAt });
            } else {
                r.loaExpiresAt = null;
                if (r.status === 'LOA') r.status = 'Challengeable';
                saveData();
                boardNeedsRefresh = true;
            }
        }
        
        if (r.cdExpiresAt) {
            if (r.cdExpiresAt > now) {
                cdArray.push({ text: `<@${r.userId}> #${rankNum} - Expire <t:${Math.floor(r.cdExpiresAt/1000)}:R>`, time: r.cdExpiresAt });
            } else {
                r.cdExpiresAt = null;
                if (r.status === 'Cooldown') r.status = 'Challengeable';
                saveData();
                boardNeedsRefresh = true;
            }
        }
    }

    if (boardNeedsRefresh) await refreshAllBoards();

    for (const setId in activeSets) {
        const s = activeSets[setId];
        challengeArray.push({ 
            text: `<@${s.defenderUser}> #${s.defenderSlot} is being challenged by <@${s.challengerUser}> #${s.challengerSlot}`,
            time: s.timestamp 
        });
    }

    loaArray.sort((a, b) => a.time - b.time);
    cdArray.sort((a, b) => a.time - b.time);
    challengeArray.sort((a, b) => a.time - b.time);

    const loaText = loaArray.length ? loaArray.map(x => x.text).join('\n') : 'None';
    const cdText = cdArray.length ? cdArray.map(x => x.text).join('\n') : 'None';
    const challengeText = challengeArray.length ? challengeArray.map(x => x.text).join('\n') : 'None';

    const content = `**Current LOA**\n${loaText}\n\n**Current Cooldowns**\n${cdText}\n\n**Current Challenging**\n${challengeText}`;

    try {
        const ch = await client.channels.fetch(STATUS_CHANNEL).catch(() => null);
        if (!ch) return;
        if (statusMessageId) {
            try {
                const msg = await ch.messages.fetch(statusMessageId);
                await msg.edit(content);
                return;
            } catch { statusMessageId = null; }
        }
        
        await clearStatusMessages(ch);
        const msg = await ch.send(content);
        statusMessageId = msg.id;
        saveConfig();
    } catch (err) { console.error('Status update failed:', err); }
}

// ---------- Auto Role Sync ----------
async function syncRoles() {
    const guild = client.guilds.cache.get(ALLOWED_SERVER);
    if (!guild) return;
    const role = guild.roles.cache.get(LB_ROLE_ID);
    if (!role) return;

    try {
        const members = await guild.members.fetch();
        const lbUsers = new Set();
        
        for (const r of masterData.ranks) {
            if (r.userId) lbUsers.add(r.userId);
        }

        for (const [id, member] of members) {
            if (member.user.bot) continue;
            const hasRole = member.roles.cache.has(LB_ROLE_ID);
            if (lbUsers.has(id) && !hasRole) {
                await member.roles.add(LB_ROLE_ID).catch(() => {});
            } else if (!lbUsers.has(id) && hasRole) {
                await member.roles.remove(LB_ROLE_ID).catch(() => {});
            }
        }
    } catch (err) { console.error('Role sync failed:', err); }
}

// ---------- Embed Builder ----------
function buildEmbeds(rankChunk, startRank) {
    const embeds = [];
    const gradientLineURL = 'https://cdn.discordapp.com/attachments/1327188364885102594/1443075988580995203/fixedbulletlines.gif?ex=6a2a26be&is=6a28d53e&hm=f5b93a84eb915e4021001f43e684d44e6169ca6ff988c4fcedeac9d5c774aac9&';

    for (let i = 0; i < rankChunk.length; i++) {
        const r = rankChunk[i] || {};
        const isVacant = !r.userId && !r.robloxUsername;
        const color = isVacant ? '#606060' : '#000000';
        const rankNumber = startRank + i;

        const embed = new EmbedBuilder().setColor(color).setImage(gradientLineURL);

        if (isVacant) {
            embed.setTitle(`Rank #${rankNumber} - Vacant`);
        } else {
            const userPing = r.userId ? `<@${r.userId}>` : 'null';
            const { displayName, profileUrl } = parseRobloxEntry(r.robloxUsername);
            const robloxDisplay = displayName || 'null';

            let description =
                `| ${userPing} |\n` +
                `Region: **${r.region || 'null'}**\n` +
                `Country: ${r.country || 'null'}\n` +
                `Stage: **${r.stageText || 'null'}**\n` +
                `-# Status: ${r.status || 'null'}\n` +
                `-# wins: ${r.wins || 'null'} losses: ${r.losses || 'null'}`;

            if (profileUrl) description += `\n\n**[Click on me to check the user's Roblox Profile!](${profileUrl})**`;

            embed.setTitle(`Rank #${rankNumber} - ${robloxDisplay}`);
            embed.setDescription(description);
            if (r.imageURL) embed.setThumbnail(r.imageURL);
        }
        embeds.push(embed);
    }
    return embeds;
}

// ---------- Commands ----------
const commands = [
    new SlashCommandBuilder()
        .setName('create')
        .setDescription('(Owner ONLY) Create/overwrite the leaderboard in this channel'),
    new SlashCommandBuilder()
        .setName('setrank')
        .setDescription('Fill a rank with player data')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-70)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addUserOption(o => o.setName('user').setDescription('Discord user to ping').setRequired(true))
        .addStringOption(o => o.setName('roblox_username').setDescription('Roblox username (use [name](link) for profile)').setRequired(true))
        .addStringOption(o => o.setName('stage').setDescription('Stage').setRequired(true))
        .addStringOption(o => o.setName('region').setDescription('Region').setRequired(true))
        .addStringOption(o => o.setName('country').setDescription('Country').setRequired(true))
        .addStringOption(o => o.setName('image_url').setDescription('Image URL for thumbnail').setRequired(false))
        .addAttachmentOption(o => o.setName('image_file').setDescription('Or upload an image file directly').setRequired(false)),
    new SlashCommandBuilder()
        .setName('editrank')
        .setDescription('Edit an existing rank (empty fields keep their current value)')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-70)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addUserOption(o => o.setName('user').setDescription('Change Discord user').setRequired(false))
        .addStringOption(o => o.setName('roblox_username').setDescription('Change Roblox username').setRequired(false))
        .addStringOption(o => o.setName('stage').setDescription('Change Stage').setRequired(false))
        .addStringOption(o => o.setName('region').setDescription('Change Region').setRequired(false))
        .addStringOption(o => o.setName('country').setDescription('Change Country').setRequired(false))
        .addStringOption(o => o.setName('image_url').setDescription('Change image URL').setRequired(false))
        .addAttachmentOption(o => o.setName('image_file').setDescription('Change image file').setRequired(false)),
    new SlashCommandBuilder()
        .setName('masteredit')
        .setDescription('(Owner ONLY) Force edit any rank data including stats')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-70)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addUserOption(o => o.setName('user').setDescription('Change Discord user').setRequired(false))
        .addStringOption(o => o.setName('roblox_username').setDescription('Change Roblox username').setRequired(false))
        .addStringOption(o => o.setName('stage').setDescription('Change Stage').setRequired(false))
        .addStringOption(o => o.setName('region').setDescription('Change Region').setRequired(false))
        .addStringOption(o => o.setName('country').setDescription('Change Country').setRequired(false))
        .addStringOption(o => o.setName('status').setDescription('Change Status').setRequired(false))
        .addStringOption(o => o.setName('wins').setDescription('Change Wins').setRequired(false))
        .addStringOption(o => o.setName('losses').setDescription('Change Losses').setRequired(false))
        .addStringOption(o => o.setName('image_url').setDescription('Change image URL').setRequired(false))
        .addAttachmentOption(o => o.setName('image_file').setDescription('Change image file').setRequired(false)),
    new SlashCommandBuilder()
        .setName('masterstatus')
        .setDescription('(Owner ONLY) Manually manage LOA and Cooldowns')
        .addStringOption(o => o.setName('action')
            .setDescription('Select the action to perform')
            .setRequired(true)
            .addChoices(
                { name: 'Add LOA', value: 'add_loa' },
                { name: 'Add Cooldown', value: 'add_cd' },
                { name: 'Remove LOA', value: 'remove_loa' },
                { name: 'Remove Cooldown', value: 'remove_cd' }
            ))
        .addUserOption(o => o.setName('user').setDescription('The user (Required for Add actions)').setRequired(false))
        .addStringOption(o => o.setName('duration').setDescription('Duration (e.g. 3d, 12h) - Required for Add actions').setRequired(false))
        .addStringOption(o => o.setName('target').setDescription('Select active LOA/CD (Required for Remove actions)').setRequired(false).setAutocomplete(true)),
    new SlashCommandBuilder()
        .setName('setloa')
        .setDescription('Set a player to LOA status')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-70)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addStringOption(o => o.setName('time').setDescription('Duration (e.g. 3d, 12h, max 14d)').setRequired(true)),
    new SlashCommandBuilder()
        .setName('anncset')
        .setDescription('Announce a challenge set')
        .addIntegerOption(o => o.setName('challenger').setDescription('Challenger rank (lower)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addIntegerOption(o => o.setName('defender').setDescription('Defender rank (higher)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addStringOption(o => o.setName('region').setDescription('Region').setRequired(true))
        .addStringOption(o => o.setName('time').setDescription('Time').setRequired(true))
        .addUserOption(o => o.setName('ref').setDescription('Referee').setRequired(true)),
    new SlashCommandBuilder()
        .setName('postset')
        .setDescription('Record a match result from an announced set')
        .addStringOption(o => o.setName('set_id').setDescription('Select the announced set').setRequired(true).setAutocomplete(true))
        .addIntegerOption(o => o.setName('winner').setDescription('The winning rank').setRequired(true).setMinValue(1).setMaxValue(70))
        .addStringOption(o => o.setName('score').setDescription('Overall score').setRequired(true))
        .addBooleanOption(o => o.setName('post').setDescription('Post the result message?').setRequired(true))
        .addStringOption(o => o.setName('region1').setDescription('Region 1 name').setRequired(false))
        .addStringOption(o => o.setName('regionscore1').setDescription('Region 1 score').setRequired(false))
        .addUserOption(o => o.setName('regionwinner1').setDescription('Region 1 winner').setRequired(false))
        .addStringOption(o => o.setName('region2').setDescription('Region 2 name').setRequired(false))
        .addStringOption(o => o.setName('regionscore2').setDescription('Region 2 score').setRequired(false))
        .addUserOption(o => o.setName('regionwinner2').setDescription('Region 2 winner').setRequired(false))
        .addStringOption(o => o.setName('region3').setDescription('Region 3 name').setRequired(false))
        .addStringOption(o => o.setName('regionscore3').setDescription('Region 3 score').setRequired(false))
        .addUserOption(o => o.setName('regionwinner3').setDescription('Region 3 winner').setRequired(false))
        .addStringOption(o => o.setName('note').setDescription('Note').setRequired(false)),
    new SlashCommandBuilder()
        .setName('swaprank')
        .setDescription('Swap the data of two ranks')
        .addIntegerOption(o => o.setName('rank1').setDescription('First rank (1-70)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addIntegerOption(o => o.setName('rank2').setDescription('Second rank (1-70)').setRequired(true).setMinValue(1).setMaxValue(70)),
    new SlashCommandBuilder()
        .setName('resetrank')
        .setDescription('Clear a rank (set to Vacant)')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-70)').setRequired(true).setMinValue(1).setMaxValue(70)),
    new SlashCommandBuilder()
        .setName('push')
        .setDescription('Remove vacant gaps by pushing players upward')
        .addIntegerOption(o => o.setName('start').setDescription('Starting rank (1-70)').setRequired(true).setMinValue(1).setMaxValue(70))
        .addIntegerOption(o => o.setName('end').setDescription('Ending rank (1-70)').setRequired(true).setMinValue(1).setMaxValue(70)),
    new SlashCommandBuilder().setName('refresh').setDescription('Update the leaderboard appearance'),
    new SlashCommandBuilder().setName('view').setDescription('View current leaderboard data'),
    new SlashCommandBuilder()
        .setName('clearsets')
        .setDescription('(Owner ONLY) Emergency wipe of all active sets'),
    new SlashCommandBuilder()
        .setName('giveaccess')
        .setDescription('Grant LB access in THIS server')
        .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true)),
    new SlashCommandBuilder()
        .setName('removeaccess')
        .setDescription('Revoke LB access in THIS server')
        .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true)),
    new SlashCommandBuilder()
        .setName('giveperm')
        .setDescription('(Owner only) Grant GLOBAL perm access')
        .addUserOption(o => o.setName('user').setDescription('The user').setRequired(true)),
    new SlashCommandBuilder()
        .setName('savelb')
        .setDescription('Save the current leaderboard and get a code (sent to your DMs)'),
    new SlashCommandBuilder()
        .setName('loadlb')
        .setDescription('Load a saved leaderboard into this channel')
        .addStringOption(o => o.setName('code').setDescription('The code from /savelb').setRequired(true))
];

const commandNames = commands.map(c => c.name);

client.once('ready', async () => {
    console.log(`✅ Logged in as ${client.user.tag}`);
    await client.application.commands.set(commands);
    console.log('Global commands registered.');
    setInterval(updateStatusMessage, 60000);
    setInterval(syncRoles, 300000);
    updateStatusMessage();
    syncRoles();
});

client.on('interactionCreate', async interaction => {
    // ---------- Autocomplete ----------
    if (interaction.isAutocomplete()) {
        if (interaction.commandName === 'postset') {
            const focused = interaction.options.getFocused();
            const choices = [];
            for (const setId in activeSets) {
                if (setId.startsWith(focused)) {
                    const s = activeSets[setId];
                    choices.push({ name: `${setId} (${s.region})`, value: setId });
                }
            }
            await interaction.respond(choices.slice(0, 25));
        } 
        else if (interaction.commandName === 'masterstatus') {
            const focused = interaction.options.getFocused(true);
            if (focused.name === 'target') {
                const action = interaction.options.getString('action');
                const choices = [];
                const now = Date.now();

                if (action === 'remove_loa' || action === 'remove_cd') {
                    for (let i = 0; i < masterData.ranks.length; i++) {
                        const r = masterData.ranks[i];
                        if (!r.userId) continue;
                        const rankNum = i + 1;
                        
                        if (action === 'remove_loa' && r.loaExpiresAt && r.loaExpiresAt > now) {
                            const text = `<@${r.userId}> #${rankNum} (Ends <t:${Math.floor(r.loaExpiresAt/1000)}:R>)`;
                            if (text.toLowerCase().includes(focused.value.toLowerCase())) {
                                choices.push({ name: text, value: `slot:${i}` });
                            }
                        }
                        if (action === 'remove_cd' && r.cdExpiresAt && r.cdExpiresAt > now) {
                            const text = `<@${r.userId}> #${rankNum} (Ends <t:${Math.floor(r.cdExpiresAt/1000)}:R>)`;
                            if (text.toLowerCase().includes(focused.value.toLowerCase())) {
                                choices.push({ name: text, value: `slot:${i}` });
                            }
                        }
                    }
                }
                await interaction.respond(choices.slice(0, 25));
            }
        }
        return;
    }

    if (!interaction.isCommand()) return;
    if (!commandNames.includes(interaction.commandName)) return;

    if (interaction.guildId !== ALLOWED_SERVER) {
        return interaction.reply({ content: '❌ This bot is locked to a specific server.', ephemeral: true });
    }

    loadAuthorizedUsers();
    const sub = interaction.commandName;
    const userId = interaction.user.id;
    const member = interaction.member;

    // Role checks
    const hasRefereeRole = member && member.roles && member.roles.cache.has(REFEREE_ROLE);
    const canManageSets = hasRefereeRole || hasServerAccess(userId, interaction.guildId);

    if (sub === 'create') {
        return interaction.reply({ content: '❌ Leaderboards are locked. Please ask <@1073592282122571947> if you need a new one.', ephemeral: true });
    }

    if (['giveperm', 'masteredit', 'masterstatus', 'clearsets'].includes(sub) && userId !== OWNER_ID) {
        return interaction.reply({ content: '❌ Owner only.', ephemeral: true });
    }

    if (['giveaccess', 'removeaccess'].includes(sub) && !hasPerm(userId)) {
        return interaction.reply({ content: '❌ You need perm access to manage users.', ephemeral: true });
    }

    // Referee check for Set commands
    if (['anncset', 'postset'].includes(sub)) {
        if (!canManageSets) {
            return interaction.reply({ content: '❌ You need LB access or Referee role to use this.', ephemeral: true });
        }
    } else if (!hasServerAccess(userId, interaction.guildId)) {
        return interaction.reply({ content: '❌ Not authorized in this server.', ephemeral: true });
    }

    // ---------- DEFER EVERYTHING BELOW THIS LINE TO PREVENT TIMEOUTS ----------
    if (!interaction.deferred && !interaction.replied) {
        await interaction.deferReply({ ephemeral: true });
    }

    // ---------- /clearsets ----------
    if (sub === 'clearsets') {
        activeSets = {};
        saveConfig();
        for (let i = 0; i < masterData.ranks.length; i++) {
            if (masterData.ranks[i].status === 'Being Challenged') {
                masterData.ranks[i].status = 'Challengeable';
            }
        }
        saveData();
        await refreshAllBoards();
        await updateStatusMessage();
        return interaction.editReply({ content: '✅ All active sets have been wiped and defender statuses reset.' });
    }

    // ---------- /masterstatus ----------
    if (sub === 'masterstatus') {
        const action = interaction.options.getString('action');

        if (action === 'add_loa' || action === 'add_cd') {
            const target = interaction.options.getUser('user');
            const durationStr = interaction.options.getString('duration');
            
            if (!target || !durationStr) return interaction.editReply(`❌ You must provide both \`user\` and \`duration\`.`);

            const ms = parseTime(durationStr);
            if (!ms) return interaction.editReply('❌ Invalid duration.');

            let found = false;
            for (let i = 0; i < masterData.ranks.length; i++) {
                const r = masterData.ranks[i];
                if (r.userId === target.id) {
                    found = true;
                    if (action === 'add_loa') {
                        r.status = 'LOA';
                        r.loaExpiresAt = Date.now() + ms;
                    } else {
                        r.status = 'Cooldown';
                        r.cdExpiresAt = Date.now() + ms;
                    }
                }
            }
            if (!found) return interaction.editReply('❌ User is not on any leaderboard.');
            saveData();
            await refreshAllBoards();
            await updateStatusMessage();
            return interaction.editReply(`✅ Added status to <@${target.id}> for ${durationStr}.`);
        }

        if (action === 'remove_loa' || action === 'remove_cd') {
            const targetStr = interaction.options.getString('target');
            if (!targetStr) return interaction.editReply(`❌ You must select a \`target\`.`);

            const slotStr = targetStr.replace('slot:', '');
            const slot = parseInt(slotStr);
            
            const r = masterData.ranks[slot];
            if (!r) return interaction.editReply('❌ Invalid target.');

            if (action === 'remove_loa') {
                r.loaExpiresAt = null;
                if (r.status === 'LOA') r.status = 'Challengeable';
            } else {
                r.cdExpiresAt = null;
                if (r.status === 'Cooldown') r.status = 'Challengeable';
            }
            saveData();
            
            await refreshAllBoards();
            await updateStatusMessage();
            return interaction.editReply(`✅ Removed status from <@${r.userId}>.`);
        }
        return;
    }

    // ---------- /giveperm & Access ----------
    if (sub === 'giveperm') {
        const target = interaction.options.getUser('user');
        if (authData.perms.includes(target.id)) return interaction.editReply({ content: `❌ Already has perm.` });
        authData.perms.push(target.id); saveAuthorizedUsers();
        return interaction.editReply({ content: `✅ Granted GLOBAL perm.` });
    }

    if (sub === 'giveaccess' || sub === 'removeaccess') {
        const target = interaction.options.getUser('user');
        if (!authData.servers[interaction.guildId]) authData.servers[interaction.guildId] = [];
        const list = authData.servers[interaction.guildId];
        if (sub === 'giveaccess') {
            if (list.includes(target.id)) return interaction.editReply({ content: `❌ Already has access.` });
            list.push(target.id); saveAuthorizedUsers();
            return interaction.editReply({ content: `✅ Granted server access.` });
        } else {
            if (!list.includes(target.id)) return interaction.editReply({ content: `❌ Doesn't have access.` });
            authData.servers[interaction.guildId] = list.filter(id => id !== target.id); saveAuthorizedUsers();
            return interaction.editReply({ content: `✅ Removed server access.` });
        }
    }

    // ---------- /anncset ----------
    if (sub === 'anncset') {
        const c = interaction.options.getInteger('challenger');
        const d = interaction.options.getInteger('defender');
        const region = interaction.options.getString('region');
        const time = interaction.options.getString('time');
        const ref = interaction.options.getUser('ref');

        if (c <= d) return interaction.editReply('❌ Challenger must be a lower spot (higher number).');
        
        const cData = masterData.ranks[c - 1];
        const dData = masterData.ranks[d - 1];
        
        const cUser = cData.userId;
        const dUser = dData.userId;
        if (!cUser || !dUser) return interaction.editReply('❌ Both slots must have players.');

        if (cData.status === 'Cooldown' || cData.status === 'LOA') 
            return interaction.editReply('❌ You cannot challenge while on Cooldown or LOA.');
        if (dData.status === 'LOA') return interaction.editReply('❌ Defender is on LOA.');
        if (dData.status === 'Being Challenged') return interaction.editReply('❌ Defender is already being challenged.');

        const setId = `${c}-vs-${d}`;
        activeSets[setId] = {
            challengerSlot: c, defenderSlot: d,
            challengerUser: cUser, defenderUser: dUser,
            region, time, ref: ref.id, timestamp: Date.now()
        };
        saveConfig();

        dData.status = 'Being Challenged';
        saveData();
        await refreshAllBoards();
        await updateStatusMessage();

        try {
            const annCh = await client.channels.fetch(ANNOUNCE_CHANNEL);
            await annCh.send(`# <@${cUser}> #${c} vs <@${dUser}> #${d}\n- region : ${region}\n- time : ${time}\n- ref : <@${ref.id}>`);
        } catch (err) { console.error('Announce failed:', err); }

        return interaction.editReply(`✅ Set announced! ID: \`${setId}\``);
    }

    // ---------- /setloa ----------
    if (sub === 'setloa') {
        const rank = interaction.options.getInteger('rank');
        const timeStr = interaction.options.getString('time');
        
        const ms = parseTime(timeStr);
        if (!ms) return interaction.editReply('❌ Invalid time.');

        const r = masterData.ranks[rank - 1];
        if (!r.userId) return interaction.editReply('❌ That slot is empty.');

        r.status = 'LOA';
        r.loaExpiresAt = Date.now() + ms;
        saveData();
        await refreshAllBoards();
        await updateStatusMessage();

        return interaction.editReply(`✅ <@${r.userId}> set to LOA for ${timeStr}.`);
    }

    // ---------- /postset ----------
    if (sub === 'postset') {
        const setId = interaction.options.getString('set_id');
        const activeSet = activeSets[setId];
        if (!activeSet) return interaction.editReply('❌ Invalid or expired set ID.');

        const p1 = activeSet.challengerSlot - 1;
        const p2 = activeSet.defenderSlot - 1;
        const w = interaction.options.getInteger('winner') - 1;
        const score = interaction.options.getString('score');
        const shouldPost = interaction.options.getBoolean('post');

        if (w !== p1 && w !== p2) return interaction.editReply('❌ Winner must be either the challenger or defender.');

        const loser = (w === p1) ? p2 : p1;
        const winnerUserBefore = masterData.ranks[w].userId;

        if (w > loser) {
            const temp = masterData.ranks[w];
            masterData.ranks[w] = masterData.ranks[loser];
            masterData.ranks[loser] = temp;
        }

        const wIdx = (w > loser) ? loser : w;
        const lIdx = (w > loser) ? w : loser;

        const wr = masterData.ranks[wIdx] || {};
        const lr = masterData.ranks[lIdx] || {};

        wr.wins = String((parseInt(wr.wins) || 0) + 1);
        wr.status = 'Challengeable';
        wr.loaExpiresAt = null;
        wr.cdExpiresAt = null;

        lr.losses = String((parseInt(lr.losses) || 0) + 1);
        lr.status = 'Cooldown';
        lr.cdExpiresAt = Date.now() + (3 * 86400000);
        lr.loaExpiresAt = null;

        masterData.ranks[wIdx] = wr;
        masterData.ranks[lIdx] = lr;

        delete activeSets[setId];
        saveConfig();
        saveData();
        await refreshAllBoards();
        await updateStatusMessage();

        if (shouldPost) {
            const lines = [];
            lines.push(`## **<@${activeSet.challengerUser}> (#${activeSet.challengerSlot}) vs <@${activeSet.defenderUser}> (#${activeSet.defenderSlot})**`);
            lines.push(`* **Score: ${score} to <@${winnerUserBefore}>**`);

            const r1 = interaction.options.getString('region1');
            if (r1) {
                const rs1 = interaction.options.getString('regionscore1') || 'null';
                const rw1u = interaction.options.getUser('regionwinner1');
                lines.push(` ${r1}: ${rs1} to ${rw1u ? `<@${rw1u.id}>` : 'null'}`);
            }
            const r2 = interaction.options.getString('region2');
            if (r2) {
                const rs2 = interaction.options.getString('regionscore2') || 'null';
                const rw2u = interaction.options.getUser('regionwinner2');
                lines.push(` ${r2} : ${rs2} to ${rw2u ? `<@${rw2u.id}>` : 'null'}`);
            }
            const r3 = interaction.options.getString('region3');
            if (r3) {
                const rs3 = interaction.options.getString('regionscore3') || 'null';
                const rw3u = interaction.options.getUser('regionwinner3');
                lines.push(` ${r3} : ${rs3} to ${rw3u ? `<@${rw3u.id}>` : 'null'}`);
            }

            const note = interaction.options.getString('note');
            if (activeSet.ref) lines.push(`* Referee: <@${activeSet.ref}>`);
            if (note) lines.push(`* Note: ${note}`);

            try {
                const target = await client.channels.fetch(POSTSET_CHANNEL);
                await target.send(lines.join('\n'));
            } catch (err) { console.error('Failed to send to postset channel:', err); }
        }

        return interaction.editReply(`✅ Match recorded. Rank #${wIdx + 1} is the winner.`);
    }

    // ---------- /masteredit ----------
    if (sub === 'masteredit') {
        const rank = interaction.options.getInteger('rank') - 1;
        const current = masterData.ranks[rank];
        const u = interaction.options.getUser('user'); if (u) current.userId = u.id;
        const r = interaction.options.getString('roblox_username'); if (r !== null) current.robloxUsername = r;
        const s = interaction.options.getString('stage'); if (s !== null) current.stageText = s;
        const rg = interaction.options.getString('region'); if (rg !== null) current.region = rg;
        const c = interaction.options.getString('country'); if (c !== null) current.country = c;
        const st = interaction.options.getString('status'); if (st !== null) current.status = st;
        const w = interaction.options.getString('wins'); if (w !== null) current.wins = w;
        const l = interaction.options.getString('losses'); if (l !== null) current.losses = l;
        const img = interaction.options.getString('image_url'); if (img !== null) current.imageURL = img;
        const att = interaction.options.getAttachment('image_file');
        if (att) {
            const perm = await storeImagePermanently(att);
            if (perm) current.imageURL = perm;
        }
        masterData.ranks[rank] = current;
        saveData();
        await refreshAllBoards();
        return interaction.editReply({ content: `✅ Master edited rank #${rank + 1}.` });
    }

    // ---------- /setrank ----------
    if (sub === 'setrank') {
        const rank = interaction.options.getInteger('rank') - 1;
        const u = interaction.options.getUser('user');
        const r = interaction.options.getString('roblox_username');
        const s = interaction.options.getString('stage');
        const rg = interaction.options.getString('region');
        const c = interaction.options.getString('country');
        let img = interaction.options.getString('image_url');
        const att = interaction.options.getAttachment('image_file');
        if (att) {
            if (!att.contentType?.startsWith('image/')) return interaction.editReply({ content: '❌ Must be image.' });
            const perm = await storeImagePermanently(att);
            if (perm) img = perm;
        }
        
        masterData.ranks[rank] = {
            ...masterData.ranks[rank],
            userId: u.id, robloxUsername: r, stageText: s, region: rg, country: c,
            status: masterData.ranks[rank].status || 'Challengeable',
            wins: masterData.ranks[rank].wins || '0',
            losses: masterData.ranks[rank].losses || '0',
            imageURL: img !== null && img !== undefined ? img : masterData.ranks[rank].imageURL
        };
        saveData(); await refreshAllBoards();
        return interaction.editReply({ content: `✅ Rank #${rank + 1} set.` });
    }

    // ---------- /editrank ----------
    if (sub === 'editrank') {
        const rank = interaction.options.getInteger('rank') - 1;
        const current = masterData.ranks[rank];
        const u = interaction.options.getUser('user'); if (u) current.userId = u.id;
        const r = interaction.options.getString('roblox_username'); if (r !== null) current.robloxUsername = r;
        const s = interaction.options.getString('stage'); if (s !== null) current.stageText = s;
        const rg = interaction.options.getString('region'); if (rg !== null) current.region = rg;
        const c = interaction.options.getString('country'); if (c !== null) current.country = c;
        const img = interaction.options.getString('image_url'); if (img !== null) current.imageURL = img;
        const att = interaction.options.getAttachment('image_file');
        if (att) {
            if (!att.contentType?.startsWith('image/')) return interaction.editReply({ content: '❌ Must be image.' });
            const perm = await storeImagePermanently(att);
            if (perm) current.imageURL = perm;
        }
        masterData.ranks[rank] = current;
        saveData(); await refreshAllBoards();
        return interaction.editReply({ content: `✅ Rank #${rank + 1} edited.` });
    }

    // ---------- /push ----------
    if (sub === 'push') {
        const start = interaction.options.getInteger('start') - 1;
        const end = interaction.options.getInteger('end') - 1;
        
        const filled = [];
        for (let i = start; i <= end; i++) {
            const r = masterData.ranks[i];
            if (r.userId || r.robloxUsername) filled.push(r);
        }
        for (let i = start; i <= end; i++) masterData.ranks[i] = emptyRank();
        for (let i = 0; i < filled.length; i++) masterData.ranks[start + i] = filled[i];
        
        const newActiveSets = {};
        for (const oldSetId in activeSets) {
            const s = activeSets[oldSetId];
            const cNewIdx = masterData.ranks.findIndex(r => r.userId === s.challengerUser);
            const dNewIdx = masterData.ranks.findIndex(r => r.userId === s.defenderUser);

            if (cNewIdx === -1 || dNewIdx === -1) continue;

            const cNewSlot = cNewIdx + 1;
            const dNewSlot = dNewIdx + 1;
            const newSetId = `${cNewSlot}-vs-${dNewSlot}`;
            
            s.challengerSlot = cNewSlot;
            s.defenderSlot = dNewSlot;
            newActiveSets[newSetId] = s;
        }
        activeSets = newActiveSets;
        saveConfig();

        saveData(); await refreshAllBoards(); await updateStatusMessage();
        return interaction.editReply(`✅ Pushed ${filled.length} player(s) upward. Sets updated.`);
    }

    // ---------- /swaprank ----------
    if (sub === 'swaprank') {
        const r1 = interaction.options.getInteger('rank1') - 1;
        const r2 = interaction.options.getInteger('rank2') - 1;
        
        const temp = masterData.ranks[r1];
        masterData.ranks[r1] = masterData.ranks[r2];
        masterData.ranks[r2] = temp;

        const r1Slot = r1 + 1;
        const r2Slot = r2 + 1;
        const newActiveSets = {};
        for (const oldSetId in activeSets) {
            const s = activeSets[oldSetId];
            
            if (s.challengerSlot === r1Slot) s.challengerSlot = r2Slot;
            else if (s.challengerSlot === r2Slot) s.challengerSlot = r1Slot;

            if (s.defenderSlot === r1Slot) s.defenderSlot = r2Slot;
            else if (s.defenderSlot === r2Slot) s.defenderSlot = r1Slot;

            const newSetId = `${s.challengerSlot}-vs-${s.defenderSlot}`;
            newActiveSets[newSetId] = s;
        }
        activeSets = newActiveSets;
        saveConfig();

        saveData(); await refreshAllBoards(); await updateStatusMessage();
        return interaction.editReply({ content: `✅ Swapped #${r1Slot} and #${r2Slot}. Sets updated.` });
    }

    if (sub === 'resetrank') {
        const rank = interaction.options.getInteger('rank') - 1;
        masterData.ranks[rank] = emptyRank();
        saveData(); await refreshAllBoards();
        return interaction.editReply({ content: `✅ Cleared #${rank + 1}.` });
    }

    if (sub === 'refresh') {
        await refreshAllBoards();
        return interaction.editReply({ content: `✅ All 7 boards refreshed.` });
    }
    
    if (sub === 'view') {
        const lines = masterData.ranks.map((r, i) => {
            const actual = i + 1;
            if (!r.userId && !r.robloxUsername) return `#${actual}: Vacant`;
            return `#${actual}: ${r.robloxUsername || 'null'} | ${r.status || 'null'} | W/L: ${r.wins || 'null'}/${r.losses || 'null'}`;
        }).join('\n');
        await interaction.editReply(`**Leaderboard (1-70):**\n${lines.slice(0, 1900)}`); 
    }
});

client.login(process.env.TOKEN);