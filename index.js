require('dotenv').config();
const http = require('http');
const { 
    Client, GatewayIntentBits, EmbedBuilder, SlashCommandBuilder, 
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, 
    ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits 
} = require('discord.js');
const fs = require('fs');

if (!fs.existsSync('./data')) fs.mkdirSync('./data', { recursive: true });

// ---------- Health Check Server for Render ----------
const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Bot is running!\n');
});
server.listen(process.env.PORT || 3000, '0.0.0.0', () => {
    console.log(`✅ Health check server listening on port ${process.env.PORT || 3000}`);
});

// ---------- Client Setup ----------
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers
    ]
});

// ---------- Hardcoded IDs ----------
const CONFIG = {
    SERVER_ID: '1487148456815362309',
    OWNER_ID: '1073592282122571947',
    STATUS_CHANNEL: '1568573241952305162',
    PANEL_CHANNEL: '1568297908430708967',
    TICKET_CATEGORY: '1568297194610491462',
    LOG_CHANNEL: '1578050830593167401',
    LB_ROLE: '1512368957728886794',
    REF_ROLE: '1512349831908032512',
    STAGE_ROLES: {
        stage0: '1492134977847033950', stage1: '1568262187741487174', stage2: '1568262159375409232', stage3: '1568262116299776121',
        high: '1568262215084015616', mid: '1568262246751019068', low: '1568262276849340477',
        strong: '1492134976932806756', stable: '1512692629366640680', weak: '1512692248532353136'
    },
    COUNTRY_ROLES: {
        korea: '1568314778299007166', china: '1568314611558654112', taiwan: '1568314676276633791', japan: '1568314519027982387',
        philippines: '1577993190596804628', indonesia: '1577992938468679680', vietnam: '1577992956894519387', thailand: '1577996369459814510',
        singapore: '1577996223091056640', russia: '1578004079656050688'
    },
    LB_CHANNELS: [
        '1493185260609863892', // 1-10
        '1507755590460379277', // 11-20
        '1513188639683907674', // 21-30
        '1568289610189250611', // 31-40
        '1568289633190551662'  // 41-50
    ]
};

// ---------- Data Management ----------
const DATA_FILE = './data/data.json';
let db = { profiles: {}, leaderboard: [], lbMessageIds: {}, tickets: {}, nextId: 1001, perms: [], pendingVerifications: {}, statusMessageId: null };

function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
            if (!db.nextId) db.nextId = 1001;
            if (!db.perms) db.perms = [];
            if (!db.pendingVerifications) db.pendingVerifications = {};
            if (!db.lbMessageIds) db.lbMessageIds = {};
        }
    } catch (err) { console.error('Data load error:', err); }
}
function saveData() {
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
loadData();

if (!db.leaderboard || db.leaderboard.length !== 50) {
    db.leaderboard = Array(50).fill(null);
    saveData();
}

// ---------- Basic Helpers ----------
const getProfile = (id) => db.profiles[id] || null;
const getProfileByDiscord = (discordId) => Object.values(db.profiles).find(p => p.discordId === discordId);
const isProfileVerified = (profile) => Boolean(profile && profile.robloxId && profile.robloxUsername && profile.robloxUsername !== 'Unverified');

function getRobloxLinkDisplay(profile) {
    if (!profile || !profile.robloxUsername || profile.robloxUsername === 'Unverified') {
        return 'Unverified';
    }
    if (profile.robloxId) {
        return `[${profile.robloxUsername}](https://www.roblox.com/users/${profile.robloxId}/profile)`;
    }
    return profile.robloxUsername;
}

// ---------- Country Flag Emoji Mapper ----------
function getCountryFlag(countryName) {
    if (!countryName) return '-';
    const flags = {
        "Korea": "🇰🇷", "China": "🇨🇳", "Taiwan": "🇹🇼", "Japan": "🇯🇵",
        "Philippines": "🇵🇭", "Indonesia": "🇮🇩", "Vietnam": "🇻🇳",
        "Thailand": "🇹🇭", "Singapore": "🇸🇬", "Russia": "🇷🇺"
    };
    return flags[countryName] || countryName;
}

// ---------- Leaderboard Role Sync ----------
async function syncLeaderboardRoles() {
    try {
        const guild = await client.guilds.fetch(CONFIG.SERVER_ID).catch(() => null);
        if (!guild) return;

        const onLbDiscordIds = new Set();
        for (const pid of db.leaderboard) {
            if (!pid) continue;
            const p = getProfile(pid);
            if (p && p.discordId) onLbDiscordIds.add(p.discordId);
        }

        for (const discordId of onLbDiscordIds) {
            const member = await guild.members.fetch(discordId).catch(() => null);
            if (member && !member.roles.cache.has(CONFIG.LB_ROLE)) {
                await member.roles.add(CONFIG.LB_ROLE).catch(() => {});
            }
        }

        const role = await guild.roles.fetch(CONFIG.LB_ROLE).catch(() => null);
        if (role) {
            for (const [memberId, member] of role.members) {
                if (!onLbDiscordIds.has(memberId)) {
                    await member.roles.remove(CONFIG.LB_ROLE).catch(() => {});
                }
            }
        }
    } catch (err) {
        console.error('LB Role sync error:', err);
    }
}

// ---------- Role Syncing Logic ----------
function getSyncedRoles(member) {
    const roles = member.roles.cache;
    let stageStr = null;
    let countryStr = null;

    let mainStage = null;
    if (roles.has(CONFIG.STAGE_ROLES.stage0)) mainStage = "0";
    else if (roles.has(CONFIG.STAGE_ROLES.stage1)) mainStage = "1";
    else if (roles.has(CONFIG.STAGE_ROLES.stage2)) mainStage = "2";
    else if (roles.has(CONFIG.STAGE_ROLES.stage3)) mainStage = "3";

    let subStage = null;
    if (roles.has(CONFIG.STAGE_ROLES.high)) subStage = "High";
    else if (roles.has(CONFIG.STAGE_ROLES.mid)) subStage = "Mid";
    else if (roles.has(CONFIG.STAGE_ROLES.low)) subStage = "Low";

    let subSubStage = null;
    if (roles.has(CONFIG.STAGE_ROLES.strong)) subSubStage = "Strong";
    else if (roles.has(CONFIG.STAGE_ROLES.stable)) subSubStage = "Stable";
    else if (roles.has(CONFIG.STAGE_ROLES.weak)) subSubStage = "Weak";

    if (mainStage && subStage) {
        stageStr = `Stage ${mainStage} ${subStage}`;
        if (subSubStage) stageStr += ` ${subSubStage}`;
    }

    const countryMap = {
        "Korea": CONFIG.COUNTRY_ROLES.korea, "China": CONFIG.COUNTRY_ROLES.china, "Taiwan": CONFIG.COUNTRY_ROLES.taiwan, "Japan": CONFIG.COUNTRY_ROLES.japan,
        "Philippines": CONFIG.COUNTRY_ROLES.philippines, "Indonesia": CONFIG.COUNTRY_ROLES.indonesia, "Vietnam": CONFIG.COUNTRY_ROLES.vietnam,
        "Thailand": CONFIG.COUNTRY_ROLES.thailand, "Singapore": CONFIG.COUNTRY_ROLES.singapore, "Russia": CONFIG.COUNTRY_ROLES.russia
    };
    for (const [name, id] of Object.entries(countryMap)) {
        if (roles.has(id)) { countryStr = name; break; }
    }

    return { stage: stageStr, country: countryStr };
}

// ---------- Roblox API Helpers ----------
async function fetchRobloxData(username) {
    try {
        const res = await fetch(`https://users.roblox.com/v1/usernames/users`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ usernames: [username], excludeBannedUsers: true })
        });
        const data = await res.json();
        if (!data.data || data.data.length === 0) return null;
        
        const userId = data.data[0].id;
        const actualName = data.data[0].name;
        
        const avatarRes = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=420x420&format=Png&isCircular=false`);
        const avatarData = await avatarRes.json();
        const avatarUrl = avatarData.data[0]?.imageUrl || null;
        
        return { id: userId, username: actualName, avatar: avatarUrl };
    } catch (err) { console.error(err); return null; }
}

async function checkRobloxBio(userId, code) {
    try {
        // 1. Primary check via Roblox Users API (with cache-buster)
        const res = await fetch(`https://users.roblox.com/v1/users/${userId}?_=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
            const data = await res.json();
            if (data.description && data.description.includes(code)) {
                return true;
            }
            console.log(`[Verify Debug] API description for ${userId}:`, JSON.stringify(data.description));
        }

        // 2. Fallback check via public profile page HTML
        const pageRes = await fetch(`https://www.roblox.com/users/${userId}/profile?_=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
        });
        if (pageRes.ok) {
            const html = await pageRes.text();
            if (html.includes(code)) return true;
        }

        return false;
    } catch (err) {
        console.error('[Verify Debug] Bio check error:', err);
        return false;
    }
}

function generateCode() {
    // Removed lookalike characters: 0, O, o, 1, l, I
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let code = '';
    for (let i = 0; i < 5; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
    return `tsbth-${code}`;
}

// ---------- Status Updater ----------
async function updateStatusMessage() {
    const now = Date.now();
    const loaList = [];
    const cdList = [];
    const challengeList = [];
    let needsRefresh = false;

    for (let i = 0; i < db.leaderboard.length; i++) {
        const pid = db.leaderboard[i];
        if (!pid) continue;
        const p = getProfile(pid);
        if (!p) continue;
        
        if (p.loaExpiresAt) {
            if (p.loaExpiresAt > now) {
                loaList.push({ text: `<@${p.discordId}> #${i + 1} - Expire <t:${Math.floor(p.loaExpiresAt/1000)}:R>`, time: p.loaExpiresAt });
            } else {
                p.loaExpiresAt = null;
                if (p.status === 'LOA') p.status = 'Challengeable';
                needsRefresh = true;
            }
        }
        if (p.cdExpiresAt) {
            if (p.cdExpiresAt > now) {
                cdList.push({ text: `<@${p.discordId}> #${i + 1} - Expire <t:${Math.floor(p.cdExpiresAt/1000)}:R>`, time: p.cdExpiresAt });
            } else {
                p.cdExpiresAt = null;
                if (p.status === 'Cooldown') p.status = 'Challengeable';
                needsRefresh = true;
            }
        }
    }

    for (const tid in db.tickets) {
        const t = db.tickets[tid];
        const c = getProfile(t.challengerId);
        const d = getProfile(t.defenderId);
        if (c && d) {
            const cSpot = db.leaderboard.indexOf(c.id) + 1;
            const dSpot = db.leaderboard.indexOf(d.id) + 1;
            challengeList.push(`<@${d.discordId}> #${dSpot} is being challenged by <@${c.discordId}> #${cSpot}`);
        }
    }

    if (needsRefresh) saveData();

    loaList.sort((a, b) => a.time - b.time);
    cdList.sort((a, b) => a.time - b.time);

    const loaText = loaList.length ? loaList.map(x => x.text).join('\n') : 'None';
    const cdText = cdList.length ? cdList.map(x => x.text).join('\n') : 'None';
    const challengeText = challengeList.length ? challengeList.join('\n') : 'None';

    const content = `**Current LOA**\n${loaText}\n\n**Current Cooldowns**\n${cdText}\n\n**Current Challenging**\n${challengeText}`;

    try {
        const ch = await client.channels.fetch(CONFIG.STATUS_CHANNEL).catch(() => null);
        if (!ch) return;
        if (db.statusMessageId) {
            try {
                const msg = await ch.messages.fetch(db.statusMessageId);
                await msg.edit(content);
                return;
            } catch { db.statusMessageId = null; }
        }
        const msg = await ch.send(content);
        db.statusMessageId = msg.id;
        saveData();
    } catch (err) { console.error('Status update failed:', err); }
}

// ---------- Command Definitions ----------
const commands = [
    new SlashCommandBuilder().setName('create').setDescription('(Owner) Wipe LB and create 50 slots'),
    new SlashCommandBuilder().setName('setrank').setDescription('Assign a profile to a spot')
        .addIntegerOption(o => o.setName('spot').setDescription('1-50').setRequired(true).setMinValue(1).setMaxValue(50))
        .addIntegerOption(o => o.setName('profile_id').setDescription('Profile ID').setRequired(true)),
    new SlashCommandBuilder().setName('editrank').setDescription('Change the profile ID on a spot')
        .addIntegerOption(o => o.setName('spot').setDescription('1-50').setRequired(true).setMinValue(1).setMaxValue(50))
        .addIntegerOption(o => o.setName('profile_id').setDescription('New Profile ID').setRequired(true)),
    new SlashCommandBuilder().setName('profile').setDescription('View a player profile')
        .addIntegerOption(o => o.setName('id').setDescription('View by Profile ID').setRequired(false))
        .addUserOption(o => o.setName('user').setDescription('View by Discord User').setRequired(false)),
    new SlashCommandBuilder().setName('createprofile').setDescription('(Perm) Create a profile for a user')
        .addUserOption(o => o.setName('user').setDescription('User to create profile for').setRequired(true)),
    new SlashCommandBuilder().setName('manualcreateprofile').setDescription('(Owner) Manually create a profile')
        .addUserOption(o => o.setName('user').setDescription('User').setRequired(true))
        .addStringOption(o => o.setName('roblox_username').setDescription('Roblox Username').setRequired(true))
        .addStringOption(o => o.setName('stage').setDescription('Stage (e.g. Stage 1 High Strong)').setRequired(true))
        .addStringOption(o => o.setName('country').setDescription('Country').setRequired(true)),
    new SlashCommandBuilder().setName('editprofile').setDescription('(Perm) Edit a profile')
        .addIntegerOption(o => o.setName('id').setDescription('Profile ID').setRequired(true))
        .addStringOption(o => o.setName('field').setDescription('Field to edit').setRequired(true)
            .addChoices(
                { name: 'Title / Display Name', value: 'displayName' },
                { name: 'Roblox Username (Owner Only)', value: 'robloxUsername' },
                { name: 'Stage', value: 'stage' },
                { name: 'Country', value: 'country' },
                { name: 'Wins', value: 'wins' },
                { name: 'Losses', value: 'losses' }
            ))
        .addStringOption(o => o.setName('value').setDescription('New Value').setRequired(true)),
    new SlashCommandBuilder().setName('deleteprofile').setDescription('(Perm) Delete a profile')
        .addIntegerOption(o => o.setName('id').setDescription('Profile ID').setRequired(true)),
    new SlashCommandBuilder().setName('voidset').setDescription('(Ref) Void an active ticket')
        .addStringOption(o => o.setName('ticket_id').setDescription('Ticket Channel ID').setRequired(true)),
    new SlashCommandBuilder().setName('postset').setDescription('(Ref) Post a match result')
        .addStringOption(o => o.setName('winner').setDescription('Winner (e.g. challenger, defender, or username)').setRequired(true))
        .addStringOption(o => o.setName('score').setDescription('Match Score (e.g. 3-1)').setRequired(true)),
    new SlashCommandBuilder().setName('giveperm').setDescription('(Owner) Grant perm access')
        .addUserOption(o => o.setName('user').setDescription('User').setRequired(true)),
    new SlashCommandBuilder().setName('removeperm').setDescription('(Owner) Remove perm access')
        .addUserOption(o => o.setName('user').setDescription('User').setRequired(true)),
    new SlashCommandBuilder().setName('viewmods').setDescription('(Owner) View all perms'),
    new SlashCommandBuilder().setName('view').setDescription('View LB data'),
    new SlashCommandBuilder().setName('refresh').setDescription('Refresh LB messages'),
    new SlashCommandBuilder().setName('resetrank').setDescription('Clear a rank slot')
        .addIntegerOption(o => o.setName('spot').setDescription('1-50').setRequired(true).setMinValue(1).setMaxValue(50)),
    new SlashCommandBuilder().setName('push').setDescription('Push players up')
        .addIntegerOption(o => o.setName('start').setDescription('Start 1-50').setRequired(true))
        .addIntegerOption(o => o.setName('end').setDescription('End 1-50').setRequired(true)),
    new SlashCommandBuilder().setName('swaprank').setDescription('Swap two spots')
        .addIntegerOption(o => o.setName('spot1').setDescription('1-50').setRequired(true))
        .addIntegerOption(o => o.setName('spot2').setDescription('1-50').setRequired(true))
].map(c => c.toJSON());

let pendingCreate = {};

client.once('ready', async () => {
    console.log(`✅ Logged in as ${client.user.tag}`);
    await client.application.commands.set(commands);
    console.log('Commands registered.');
    
    const ch = await client.channels.fetch(CONFIG.PANEL_CHANNEL).catch(() => null);
    if (ch) {
        const msgs = await ch.messages.fetch({ limit: 10 });
        if (!msgs.some(m => m.author.id === client.user.id)) {
            const embed = new EmbedBuilder().setColor('#2F3136').setTitle('Challenge Tickets').setDescription(`**Challenge**: challenge a player above you on the leaderboard.\n**Create**: make your profile (one profile works in every server).\n**Update**: sync your profile with your current roles.\n**Force Unverify**: unverify your roblox account from the bot (your profile's status are still kept)\n\n**Challenge Range**:\n1-10 = 1 range\n11-30 = 2 range\n31-50 = 3 range\n\n**Rank Requirements**:\ntop 1-10 lb = 1 mid+ / supervised 1 low\ntop 11-30 lb = 1 low+\ntop 31-50 lb = 2 high+`)
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('btn_challenge').setLabel('Challenge').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('btn_create').setLabel('Create').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('btn_update').setLabel('Update').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('btn_unverify').setLabel('Force Unverify').setStyle(ButtonStyle.Danger)
            );
            await ch.send({ embeds: [embed], components: [row] });
        }
    }
    await syncLeaderboardRoles();
    setInterval(updateStatusMessage, 60000);
    updateStatusMessage();
});

// ---------- Logger Helper ----------
async function logAction(guild, executorId, action, details, color = '#FF0000') {
    try {
        const logCh = await client.channels.fetch(CONFIG.LOG_CHANNEL).catch(() => null);
        if (!logCh) return;

        const safeDetails = String(details || 'None').slice(0, 1024);
        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(`📝 ${action}`)
            .addFields(
                { name: 'Executor', value: `<@${executorId}> (\`${executorId}\`)`, inline: true },
                { name: 'Action', value: action, inline: true },
                { name: 'Details', value: safeDetails }
            )
            .setTimestamp();

        await logCh.send({ embeds: [embed] }).catch(async () => {
            await logCh.send(`📝 **[${action}]** by <@${executorId}> (\`${executorId}\`)\n${safeDetails}`).catch(() => {});
        });
    } catch (e) {
        console.error('Log failed:', e);
    }
}

// ---------- Profile Embed Generator ----------
function generateProfileEmbed(profile, member) {
    const lbIndex = db.leaderboard.indexOf(profile.id);
    const rankStr = lbIndex !== -1 ? `#${lbIndex + 1}` : 'Not on leaderboard';
    const winRate = (profile.wins + profile.losses) === 0 ? 0 : Math.round((profile.wins / (profile.wins + profile.losses)) * 100);
    const joinedTs = member ? Math.floor(member.joinedTimestamp / 1000) : Math.floor(Date.now() / 1000);
    const flagEmoji = getCountryFlag(profile.country);
    const titleName = profile.displayName || profile.robloxUsername || 'Unverified';
    const rbxDisplay = getRobloxLinkDisplay(profile);

    const embed = new EmbedBuilder()
        .setColor('#000000')
        .setTitle(`#${profile.id} · ${titleName}`)
        .setDescription(
            `**Discord**: <@${profile.discordId}>\n` +
            `**Roblox**: ${rbxDisplay}\n` +
            `**Joined**: <t:${joinedTs}:D>\n` +
            `**Record**: ${profile.wins} wins, ${profile.losses} losses (${winRate}% win rate) | Streak: ${profile.streak || 0}\n\n` +
            `### Tokyo Ranking\n` +
            `**Stage**: ${profile.stage || 'None'}\n` +
            `**Country**: ${flagEmoji}\n` +
            `**Rank** (Tokyo Leaderboard): ${rankStr}`
        );
    if (profile.avatarUrl) embed.setThumbnail(profile.avatarUrl);
    return embed;
}

// ---------- Leaderboard Display Logic ----------
function buildChannelEmbeds(boardIndex) {
    const gradientLineURL = 'https://cdn.discordapp.com/attachments/1327188364885102594/1443075988580995203/fixedbulletlines.gif?ex=6b157a7e&is=6b1428fe&hm=0461bc6a34da88f783cce4325e2f57b0c958d2d991db451863e9437423e13a76&';
    const embeds = [];

    for (let j = 0; j < 10; j++) {
        const spot = boardIndex * 10 + j;
        const pid = db.leaderboard[spot];
        const profile = pid ? getProfile(pid) : null;

        const embed = new EmbedBuilder().setImage(gradientLineURL);

        if (profile) {
            const winRate = (profile.wins + profile.losses) === 0 ? 0 : Math.round((profile.wins / (profile.wins + profile.losses)) * 100);
            const flagEmoji = getCountryFlag(profile.country);
            const titleName = profile.displayName || profile.robloxUsername || 'Unverified';
            const rbxLink = getRobloxLinkDisplay(profile);

            embed
                .setColor('#000000')
                .setTitle(`Rank #${spot + 1} - ${titleName}`)
                .setDescription(
                    `**ID**: ${profile.id}\n` +
                    `| <@${profile.discordId}> |\n` +
                    `<< | ${rbxLink} | >>\n` +
                    `Region: **Tokyo**\n` +
                    `Country: ${flagEmoji}\n` +
                    `Stage: **${profile.stage}**\n` +
                    `-# Status: ${profile.status || 'Challengeable'}\n` +
                    `-# record: ${profile.wins} W, ${profile.losses} L (${winRate}%) | streak: ${profile.streak || 0}`
                );

            if (profile.avatarUrl) {
                embed.setThumbnail(profile.avatarUrl);
            } else if (profile.robloxId) {
                embed.setThumbnail(`https://www.roblox.com/headshot-thumbnail/image?userId=${profile.robloxId}&width=420&height=420&format=png`);
            }
        } else {
            embed
                .setColor('#606060')
                .setTitle(`Rank #${spot + 1} - Vacant`)
                .setDescription(
                    `| Vacant |\n` +
                    `<< | Vacant | >>\n` +
                    `Region: -\n` +
                    `Country: -\n` +
                    `Stage: -`
                );
        }
        embeds.push(embed);
    }
    return embeds;
}

async function updateLB(changedSpots = null, forceRecreate = false) {
    let targetBoards;
    if (Array.isArray(changedSpots) && changedSpots.length > 0) {
        const boardSet = new Set();
        for (const spotIdx of changedSpots) {
            if (spotIdx >= 0 && spotIdx < 50) boardSet.add(Math.floor(spotIdx / 10));
        }
        targetBoards = Array.from(boardSet);
    } else {
        targetBoards = [0, 1, 2, 3, 4];
    }

    let messageIdsChanged = false;
    for (const i of targetBoards) {
        const chId = CONFIG.LB_CHANNELS[i];
        const ch = await client.channels.fetch(chId).catch(() => null);
        if (!ch) continue;

        const embeds = buildChannelEmbeds(i);
        let existingMsgId = db.lbMessageIds[chId] || null;

        if (!existingMsgId) {
            const msgs = await ch.messages.fetch({ limit: 15 }).catch(() => null);
            if (msgs) {
                const botMsg = msgs.find(m => m.author.id === client.user.id);
                if (botMsg) {
                    existingMsgId = botMsg.id;
                    db.lbMessageIds[chId] = existingMsgId;
                    messageIdsChanged = true;
                }
            }
        }

        if (existingMsgId && !forceRecreate) {
            try {
                const msg = await ch.messages.fetch(existingMsgId);
                await msg.edit({ embeds });
                continue;
            } catch {
                db.lbMessageIds[chId] = null;
                messageIdsChanged = true;
            }
        }

        if (forceRecreate) {
            const msgs = await ch.messages.fetch({ limit: 20 }).catch(() => null);
            if (msgs) {
                const botMsgs = msgs.filter(m => m.author.id === client.user.id);
                for (const m of botMsgs.values()) await m.delete().catch(() => {});
            }
        }

        const sentMsg = await ch.send({ embeds }).catch(() => null);
        if (sentMsg) {
            db.lbMessageIds[chId] = sentMsg.id;
            messageIdsChanged = true;
        }
    }
    if (messageIdsChanged) saveData();
}

// ---------- Unified Interaction Handler ----------
client.on('interactionCreate', async interaction => {
    const { user, guildId, guild } = interaction;
    if (guildId !== CONFIG.SERVER_ID) {
        if (interaction.isRepliable()) return interaction.reply({ content: 'Bot locked to main server.', ephemeral: true });
        return;
    }

    const isOwner = user.id === CONFIG.OWNER_ID;
    const isPerm = db.perms?.includes(user.id) || isOwner; 
    const isRef = interaction.member?.roles.cache.has(CONFIG.REF_ROLE) || isPerm;

    // ---------- CHAT COMMANDS ----------
    if (interaction.isChatInputCommand()) {
        const { commandName } = interaction;

        if (commandName === 'create') {
            if (!isOwner) return interaction.reply({ content: 'Owner only.', ephemeral: true });
            if (db.leaderboard.some(id => id !== null)) {
                const code = Math.floor(1000 + Math.random() * 9000).toString();
                pendingCreate[user.id] = code;
                const modal = new ModalBuilder().setCustomId('modal_confirm_create').setTitle('Confirm Wipe');
                const input = new TextInputBuilder().setCustomId('confirm_code').setLabel(`Type the code: ${code}`).setStyle(TextInputStyle.Short).setRequired(true);
                modal.addComponents(new ActionRowBuilder().addComponents(input));
                return interaction.showModal(modal);
            }
            db.leaderboard = Array(50).fill(null); saveData();
            await updateLB(null, true);
            await syncLeaderboardRoles();
            await logAction(guild, user.id, 'Command: /create', 'Initialized 50 empty leaderboard slots.', '#FFA500');
            return interaction.reply({ content: '✅ Leaderboard wiped and 50 empty slots created.', ephemeral: true });
        }

        const requiresPerm = ['createprofile', 'manualcreateprofile', 'editprofile', 'deleteprofile', 'giveperm'];
        if (requiresPerm.includes(commandName) && !isPerm && !isOwner) return interaction.reply({ content: '❌ You need Perm access.', ephemeral: true });
        if (commandName === 'manualcreateprofile' && !isOwner) return interaction.reply({ content: '❌ Owner only.', ephemeral: true });
        if (commandName === 'viewmods' && !isOwner) return interaction.reply({ content: '❌ Owner only.', ephemeral: true });
        if (['voidset', 'postset'].includes(commandName) && !isRef) return interaction.reply({ content: '❌ You need Ref access.', ephemeral: true });

        if (commandName === 'setrank') {
            const spot = interaction.options.getInteger('spot');
            const profileId = interaction.options.getInteger('profile_id').toString();
            const targetProfile = getProfile(profileId);
            if (!targetProfile) return interaction.reply({ content: `❌ Profile ID ${profileId} does not exist.`, ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            const prevPid = db.leaderboard[spot - 1];
            db.leaderboard[spot - 1] = profileId; saveData();
            await updateLB([spot - 1]);
            await syncLeaderboardRoles();
            await logAction(guild, user.id, 'Command: /setrank', `Spot **#${spot}** set to Profile **#${profileId}** (${targetProfile.robloxUsername})${prevPid ? ` (Replaced Profile #${prevPid})` : ''}`, '#3498DB');
            return interaction.editReply({ content: `✅ Assigned Profile #${profileId} to spot #${spot}.` });
        }

        if (commandName === 'editrank') {
            const spot = interaction.options.getInteger('spot');
            const profileId = interaction.options.getInteger('profile_id').toString();
            const targetProfile = getProfile(profileId);
            if (!targetProfile) return interaction.reply({ content: `❌ Profile ID ${profileId} does not exist.`, ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            const prevPid = db.leaderboard[spot - 1];
            db.leaderboard[spot - 1] = profileId; saveData();
            await updateLB([spot - 1]);
            await syncLeaderboardRoles();
            await logAction(guild, user.id, 'Command: /editrank', `Spot **#${spot}** changed to Profile **#${profileId}** (${targetProfile.robloxUsername})${prevPid ? ` (Previous: #${prevPid})` : ''}`, '#3498DB');
            return interaction.editReply({ content: `✅ Spot #${spot} is now Profile #${profileId}.` });
        }

        if (commandName === 'profile') {
            await interaction.deferReply(); 
            const idOpt = interaction.options.getInteger('id');
            const userOpt = interaction.options.getUser('user');
            let targetProfile = null;
            if (idOpt) {
                targetProfile = getProfile(idOpt.toString());
                if (!targetProfile) return interaction.editReply({ content: `❌ Profile ID ${idOpt} does not exist.` });
            } else if (userOpt) {
                targetProfile = getProfileByDiscord(userOpt.id);
                if (!targetProfile) return interaction.editReply({ content: `❌ <@${userOpt.id}> does not have a profile.` });
            } else {
                targetProfile = getProfileByDiscord(user.id);
                if (!targetProfile) return interaction.editReply({ content: `❌ You do not have a profile.` });
            }
            const targetMember = await interaction.guild.members.fetch(targetProfile.discordId).catch(() => null);
            return interaction.editReply({ embeds: [generateProfileEmbed(targetProfile, targetMember)] });
        }

        if (commandName === 'createprofile') {
            const targetUser = interaction.options.getUser('user');
            const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
            if (!targetMember) return interaction.reply({ content: 'User not found in server.', ephemeral: true });
            if (getProfileByDiscord(targetUser.id)) return interaction.reply({ content: `❌ <@${targetUser.id}> already has a profile.`, ephemeral: true });
            const synced = getSyncedRoles(targetMember);
            if (!synced.stage || !synced.country) return interaction.reply({ content: `❌ User is missing required Stage or Country roles.`, ephemeral: true });
            const newId = db.nextId.toString(); db.nextId++;
            db.profiles[newId] = { id: newId, discordId: targetUser.id, displayName: 'Unverified', robloxUsername: 'Unverified', robloxId: null, avatarUrl: null, stage: synced.stage, country: synced.country, wins: 0, losses: 0, streak: 0 };
            saveData();
            await logAction(guild, user.id, 'Command: /createprofile', `Created Profile **#${newId}** for <@${targetUser.id}>`, '#2ECC71');
            return interaction.reply({ content: `✅ Created profile **#${newId}** for <@${targetUser.id}>.`, ephemeral: true });
        }

        if (commandName === 'manualcreateprofile') {
            const targetUser = interaction.options.getUser('user');
            const rbxName = interaction.options.getString('roblox_username');
            const stage = interaction.options.getString('stage');
            const country = interaction.options.getString('country');
            if (getProfileByDiscord(targetUser.id)) return interaction.reply({ content: `❌ <@${targetUser.id}> already has a profile.`, ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            const rbxData = await fetchRobloxData(rbxName);
            const newId = db.nextId.toString(); db.nextId++;
            const finalRbx = rbxData ? rbxData.username : rbxName;
            db.profiles[newId] = { id: newId, discordId: targetUser.id, displayName: finalRbx, robloxUsername: finalRbx, robloxId: rbxData ? rbxData.id : null, avatarUrl: rbxData ? rbxData.avatar : null, stage, country, wins: 0, losses: 0, streak: 0 };
            saveData();
            await logAction(guild, user.id, 'Command: /manualcreateprofile', `Created Profile **#${newId}** | Roblox: **${finalRbx}**`, '#2ECC71');
            return interaction.editReply({ content: `✅ Manually created Profile **#${newId}**.` });
        }

        if (commandName === 'editprofile') {
            const id = interaction.options.getInteger('id').toString();
            const field = interaction.options.getString('field');
            const value = interaction.options.getString('value');
            const profile = getProfile(id);
            if (!profile) return interaction.reply({ content: `❌ Profile ID ${id} does not exist.`, ephemeral: true });

            if (field === 'robloxUsername' && !isOwner) {
                return interaction.reply({ content: '❌ Only the server owner can edit the verified Roblox username.', ephemeral: true });
            }

            await interaction.deferReply({ ephemeral: true });
            const oldVal = profile[field];

            if (field === 'robloxUsername') {
                const rbxData = await fetchRobloxData(value);
                if (rbxData) {
                    profile.robloxUsername = rbxData.username;
                    profile.robloxId = rbxData.id;
                    profile.avatarUrl = rbxData.avatar;
                } else {
                    profile.robloxUsername = value;
                }
            } else {
                profile[field] = isNaN(value) ? value : parseInt(value);
            }
            saveData();

            const lbIdx = db.leaderboard.indexOf(id);
            if (lbIdx !== -1) await updateLB([lbIdx]);
            await logAction(guild, user.id, 'Command: /editprofile', `Profile **#${id}** | Field \`${field}\`: \`${oldVal}\` → \`${profile[field]}\``, '#F1C40F');
            return interaction.editReply({ content: `✅ Updated **${field}** for Profile #${id} to \`${profile[field]}\`.` });
        }

        if (commandName === 'deleteprofile') {
            const id = interaction.options.getInteger('id').toString();
            const profile = getProfile(id);
            if (!profile) return interaction.reply({ content: `❌ Profile ID ${id} does not exist.`, ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            const changedSpots = [];
            db.leaderboard = db.leaderboard.map((pId, idx) => {
                if (pId === id) { changedSpots.push(idx); return null; }
                return pId;
            });
            delete db.profiles[id]; saveData();
            if (changedSpots.length > 0) await updateLB(changedSpots);
            await syncLeaderboardRoles();
            await logAction(guild, user.id, 'Command: /deleteprofile', `Deleted Profile **#${id}** (${profile.robloxUsername})`, '#E74C3C');
            return interaction.editReply({ content: `✅ Deleted Profile #${id} and removed from LB.` });
        }

        if (commandName === 'postset') {
            const ticketId = interaction.channelId;
            const ticket = db.tickets[ticketId];
            if (!ticket) return interaction.reply({ content: '❌ This command must be used inside an active challenge ticket channel.', ephemeral: true });
            
            const cProfile = getProfile(ticket.challengerId);
            const dProfile = getProfile(ticket.defenderId);
            if (!cProfile || !dProfile) return interaction.reply({ content: '❌ Profiles missing for this ticket.', ephemeral: true });

            const winnerInput = interaction.options.getString('winner').toLowerCase().trim();
            const score = interaction.options.getString('score');

            let winner = null;
            let loser = null;

            const cDisplay = (cProfile.displayName || '').toLowerCase();
            const dDisplay = (dProfile.displayName || '').toLowerCase();

            if (winnerInput.includes('challenger') || winnerInput === cProfile.robloxUsername.toLowerCase() || (cDisplay && winnerInput === cDisplay) || winnerInput === cProfile.id) {
                winner = cProfile;
                loser = dProfile;
            } else if (winnerInput.includes('defender') || winnerInput === dProfile.robloxUsername.toLowerCase() || (dDisplay && winnerInput === dDisplay) || winnerInput === dProfile.id) {
                winner = dProfile;
                loser = cProfile;
            } else {
                return interaction.reply({ content: `❌ Could not determine winner from "${winnerInput}". Type "challenger", "defender", or the winner's username.`, ephemeral: true });
            }

            await interaction.deferReply();

            const cSpot = db.leaderboard.indexOf(cProfile.id);
            const dSpot = db.leaderboard.indexOf(dProfile.id);
            const changedSpots = [];
            if (cSpot !== -1) changedSpots.push(cSpot);
            if (dSpot !== -1) changedSpots.push(dSpot);

            let swapped = false;
            if (winner.id === cProfile.id && cSpot !== -1 && dSpot !== -1 && cSpot > dSpot) {
                db.leaderboard[dSpot] = cProfile.id;
                db.leaderboard[cSpot] = dProfile.id;
                swapped = true;
            }

            winner.wins++;
            winner.streak = (winner.streak || 0) + 1;
            winner.status = 'Challengeable';

            loser.losses++;
            loser.streak = 0;
            loser.status = 'Cooldown';

            delete db.tickets[ticketId];
            saveData();

            if (changedSpots.length > 0) await updateLB(changedSpots);
            await syncLeaderboardRoles();

            await logAction(guild, user.id, 'Command: /postset', `Ticket \`${ticketId}\` | Winner: **${winner.robloxUsername}** | Loser: **${loser.robloxUsername}** | Score: \`${score}\` | Swapped: ${swapped ? 'Yes' : 'No'}`, '#2ECC71');
            
            await interaction.editReply({ content: `✅ Match recorded! Score: **${score}**. Winner: **${winner.robloxUsername}** (+1 W), Loser: **${loser.robloxUsername}** (+1 L).` });
            
            const ch = guild.channels.cache.get(ticketId);
            if (ch) await ch.delete().catch(() => {});
        }

        if (commandName === 'voidset') {
            const ticketId = interaction.options.getString('ticket_id');
            const ticket = db.tickets[ticketId];
            if (!ticket) return interaction.reply({ content: '❌ Invalid ticket ID.', ephemeral: true });
            const dProfile = getProfile(ticket.defenderId);
            if (dProfile) {
                dProfile.status = 'Challengeable';
                const dSpot = db.leaderboard.indexOf(dProfile.id);
                if (dSpot !== -1) await updateLB([dSpot]);
            }
            delete db.tickets[ticketId]; saveData();
            await logAction(guild, user.id, 'Command: /voidset', `Voided Ticket \`${ticketId}\``, '#E67E22');
            return interaction.reply({ content: `✅ Set voided.` });
        }

        if (commandName === 'viewmods') {
            return interaction.reply({ content: `**Current Perms:**\n${db.perms.map(p => `<@${p}>`).join('\n') || 'None'}`, ephemeral: true });
        }

        if (commandName === 'giveperm') {
            const target = interaction.options.getUser('user');
            if (!db.perms.includes(target.id)) { db.perms.push(target.id); saveData(); }
            await logAction(guild, user.id, 'Command: /giveperm', `Granted Perm to <@${target.id}>`, '#9B59B6');
            return interaction.reply({ content: `✅ Gave Perm to <@${target.id}>.`, ephemeral: true });
        }

        if (commandName === 'removeperm') {
            const target = interaction.options.getUser('user');
            if (db.perms.includes(target.id)) {
                db.perms = db.perms.filter(id => id !== target.id);
                saveData();
                await logAction(guild, user.id, 'Command: /removeperm', `Removed Perm from <@${target.id}>`, '#9B59B6');
                return interaction.reply({ content: `✅ Removed Perm from <@${target.id}>.`, ephemeral: true });
            }
            return interaction.reply({ content: `❌ <@${target.id}> does not have Perm.`, ephemeral: true });
        }
		
        if (commandName === 'refresh') {
            await interaction.deferReply({ ephemeral: true });
            await updateLB(null, false);
            await syncLeaderboardRoles();
            await logAction(guild, user.id, 'Command: /refresh', 'Refreshed all leaderboard boards & synced roles.', '#95A5A6');
            return interaction.editReply('✅ All LB channels refreshed in place & roles synced.');
        }

        if (commandName === 'view') {
            const list = db.leaderboard.map((pid, i) => !pid ? `#${i + 1}: Vacant` : `#${i + 1}: ${getProfile(pid)?.displayName || getProfile(pid)?.robloxUsername || 'Unknown'} (ID: ${pid})`).join('\n');
            return interaction.reply({ content: `**LB Data:**\n${list.slice(0, 1900)}`, ephemeral: true });
        }

        if (commandName === 'resetrank') {
            const spot = interaction.options.getInteger('spot');
            await interaction.deferReply({ ephemeral: true });
            const prevPid = db.leaderboard[spot - 1];
            const prevProf = prevPid ? getProfile(prevPid) : null;
            db.leaderboard[spot - 1] = null; saveData();
            await updateLB([spot - 1]);
            await syncLeaderboardRoles();
            await logAction(guild, user.id, 'Command: /resetrank', `Cleared spot **#${spot}**${prevProf ? ` (Removed #${prevPid} ${prevProf.robloxUsername})` : ''}`, '#E74C3C');
            return interaction.editReply({ content: `✅ Cleared spot #${spot}.` });
        }
		
        if (commandName === 'push') {
            const start = interaction.options.getInteger('start') - 1; 
            const end = interaction.options.getInteger('end') - 1;
            await interaction.deferReply({ ephemeral: true });
            const filled = db.leaderboard.slice(start, end + 1).filter(id => id !== null);
            const changedSpots = [];
            for (let i = start; i <= end; i++) {
                db.leaderboard[i] = null;
                changedSpots.push(i);
            }
            for (let i = 0; i < filled.length; i++) db.leaderboard[start + i] = filled[i];
            saveData(); await updateLB(changedSpots);
            await logAction(guild, user.id, 'Command: /push', `Pushed **${filled.length}** player(s) from **#${start + 1}** to **#${end + 1}**`, '#3498DB');
            return interaction.editReply({ content: `✅ Pushed ${filled.length} player(s).` });
        }

        if (commandName === 'swaprank') {
            const s1 = interaction.options.getInteger('spot1') - 1; 
            const s2 = interaction.options.getInteger('spot2') - 1;
            await interaction.deferReply({ ephemeral: true });
            const temp = db.leaderboard[s1]; 
            db.leaderboard[s1] = db.leaderboard[s2]; 
            db.leaderboard[s2] = temp;
            saveData(); await updateLB([s1, s2]);
            await logAction(guild, user.id, 'Command: /swaprank', `Swapped spot **#${s1 + 1}** and **#${s2 + 1}**`, '#3498DB');
            return interaction.editReply({ content: `✅ Swapped #${s1 + 1} and #${s2 + 1}.` });
        }
    }

    // ---------- BUTTONS ----------
    if (interaction.isButton()) {
        const { customId, member } = interaction;

        if (customId === 'btn_create') {
            if (getProfileByDiscord(user.id)) return interaction.reply({ content: `You already have a profile (ID '${getProfileByDiscord(user.id).id}').`, ephemeral: true });
            const synced = getSyncedRoles(member);
            if (!synced.stage || !synced.country) return interaction.reply({ content: '❌ Missing required Stage/Country roles.', ephemeral: true });
            const modal = new ModalBuilder().setCustomId('modal_verify').setTitle('Roblox Verification');
            const input = new TextInputBuilder().setCustomId('rbx_input').setLabel('Fill in your Roblox Username').setStyle(TextInputStyle.Short).setRequired(true);
            modal.addComponents(new ActionRowBuilder().addComponents(input));
            return interaction.showModal(modal);
        }

        if (customId === 'btn_verify_final') {
            const pending = db.pendingVerifications?.[user.id];
            if (!pending) return interaction.reply({ content: '❌ No pending verification found.', ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            if (!(await checkRobloxBio(pending.rbxData.id, pending.code))) return interaction.editReply(`❌ Code \`${pending.code}\` not found in bio.`);

            const existingProfile = getProfileByDiscord(user.id);
            if (existingProfile) {
                const wasUnverifiedOrSame = !existingProfile.displayName || existingProfile.displayName === 'Unverified' || existingProfile.displayName === existingProfile.robloxUsername;
                existingProfile.robloxUsername = pending.rbxData.username;
                if (wasUnverifiedOrSame) {
                    existingProfile.displayName = pending.rbxData.username;
                }
                existingProfile.robloxId = pending.rbxData.id;
                existingProfile.avatarUrl = pending.rbxData.avatar;
                existingProfile.stage = pending.synced.stage;
                existingProfile.country = pending.synced.country;
                delete db.pendingVerifications[user.id];
                saveData();

                const lbIdx = db.leaderboard.indexOf(existingProfile.id);
                if (lbIdx !== -1) await updateLB([lbIdx]);

                await logAction(guild, user.id, 'Re-Verify Profile', `Profile **#${existingProfile.id}** re-verified as **${pending.rbxData.username}**`, '#2ECC71');
                return interaction.editReply({ content: `✅ Verified as **${pending.rbxData.username}**! Profile ID: **#${existingProfile.id}**.`, components: [] });
            }

            const newId = db.nextId.toString(); db.nextId++;
            db.profiles[newId] = {
                id: newId,
                discordId: user.id,
                displayName: pending.rbxData.username,
                robloxUsername: pending.rbxData.username,
                robloxId: pending.rbxData.id,
                avatarUrl: pending.rbxData.avatar,
                stage: pending.synced.stage,
                country: pending.synced.country,
                wins: 0,
                losses: 0,
                streak: 0
            };
            delete db.pendingVerifications[user.id]; saveData();
            await logAction(guild, user.id, 'Create Profile', `Created Profile **#${newId}** | Roblox: **${pending.rbxData.username}**`, '#2ECC71');
            return interaction.editReply({ content: `✅ Verified as **${pending.rbxData.username}**! Profile ID: **#${newId}**.`, components: [] });
        }

        if (customId === 'btn_update') {
            const profile = getProfileByDiscord(user.id);
            if (!profile) return interaction.reply({ content: '❌ Create a profile first.', ephemeral: true });
            const synced = getSyncedRoles(member);
            if (!synced.stage || !synced.country) return interaction.reply({ content: '❌ Missing required roles for update.', ephemeral: true });

            if (!isProfileVerified(profile)) {
                const modal = new ModalBuilder().setCustomId('modal_verify').setTitle('Roblox Verification');
                const input = new TextInputBuilder().setCustomId('rbx_input').setLabel('Fill in your Roblox Username').setStyle(TextInputStyle.Short).setRequired(true);
                modal.addComponents(new ActionRowBuilder().addComponents(input));
                return interaction.showModal(modal);
            }

            await interaction.deferReply({ ephemeral: true });
            profile.stage = synced.stage; profile.country = synced.country;
            let rbxUpdate = false;
            if (profile.robloxId) {
                const rbxRes = await fetch(`https://users.roblox.com/v1/users/${profile.robloxId}`); const rbxData = await rbxRes.json();
                if (rbxData && rbxData.description !== undefined) {
                    const avatarRes = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${profile.robloxId}&size=420x420&format=Png&isCircular=false`);
                    profile.avatarUrl = (await avatarRes.json()).data[0]?.imageUrl || profile.avatarUrl; rbxUpdate = true;
                }
            }
            saveData();
            const lbIdx = db.leaderboard.indexOf(profile.id);
            if (lbIdx !== -1) await updateLB([lbIdx]);
            await logAction(guild, user.id, 'Update Profile', `Profile **#${profile.id}** (${profile.robloxUsername}) updated roles.`, '#3498DB');
            return interaction.editReply({ content: `✅ **Updated:**\n- Avatar refreshed ${rbxUpdate ? '' : '(Skipped)'}\n- Stage: ${profile.stage}\n- Country: ${profile.country}` });
        }

        if (customId === 'btn_unverify') {
            const profile = getProfileByDiscord(user.id);
            if (!profile || !isProfileVerified(profile)) {
                return interaction.reply({ content: '❌ There is not a single account connected to your profile.', ephemeral: true });
            }
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('btn_confirm_unverify').setLabel('Yes, Unverify me').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId('btn_cancel_unverify').setLabel('Cancel').setStyle(ButtonStyle.Secondary)
            );
            return interaction.reply({
                content: `⚠️ Are you sure? You will lose Roblox data. (Currently connected to **${profile.robloxUsername}**)`,
                components: [row],
                ephemeral: true
            });
        }

        if (customId === 'btn_confirm_unverify') {
            const profile = getProfileByDiscord(user.id);
            if (!profile) return interaction.update({ content: '❌ No profile.', components: [] });
            const prevRbx = profile.robloxUsername;
            if (!profile.displayName || profile.displayName === prevRbx) {
                profile.displayName = 'Unverified';
            }
            profile.robloxUsername = 'Unverified';
            profile.robloxId = null;
            profile.avatarUrl = null;
            saveData();

            const lbIdx = db.leaderboard.indexOf(profile.id);
            if (lbIdx !== -1) await updateLB([lbIdx]);
            await logAction(guild, user.id, 'Force Unverify', `Unverified Profile **#${profile.id}** (Disconnected: **${prevRbx}**)`, '#E67E22');
            return interaction.update({ content: '✅ Unverified. Stats kept.', components: [] });
        }

        if (customId === 'btn_cancel_unverify') return interaction.update({ content: 'Cancelled.', components: [] });

        if (customId === 'btn_challenge') {
            const profile = getProfileByDiscord(user.id);
            if (!profile) return interaction.reply({ content: '❌ Create a profile first.', ephemeral: true });
            if (!isProfileVerified(profile)) {
                return interaction.reply({ content: '❌ You are currently unverified. Press **Update** to verify a Roblox account first before challenging.', ephemeral: true });
            }

            const lbIndex = db.leaderboard.indexOf(profile.id);
            
            if (lbIndex === -1) {
                const s = profile.stage || '';
                const isStage0 = s.startsWith('Stage 0'), isStage1H = s.startsWith('Stage 1 High'), isStage1M = s.startsWith('Stage 1 Mid'), isStage1L = s.startsWith('Stage 1 Low'), isStage2H = s.startsWith('Stage 2 High');
                
                let openSpot = -1;
                if (isStage0 || isStage1H || isStage1M) openSpot = db.leaderboard.findIndex((id, idx) => idx >= 0 && idx <= 9 && id === null);
                else if (isStage1L) openSpot = db.leaderboard.findIndex((id, idx) => idx >= 10 && idx <= 29 && id === null);
                else if (isStage2H) openSpot = db.leaderboard.findIndex((id, idx) => idx >= 30 && idx <= 49 && id === null);
                
                if (openSpot !== -1) {
                    await interaction.deferReply({ ephemeral: true });
                    db.leaderboard[openSpot] = profile.id; saveData();
                    await updateLB([openSpot]);
                    await syncLeaderboardRoles();
                    await logAction(guild, user.id, 'Claim Vacancy', `Profile **#${profile.id}** claimed vacancy at **#${openSpot + 1}**`, '#2ECC71');
                    return interaction.editReply({ content: `✅ Claimed vacancy at #${openSpot + 1}!` });
                }
                return interaction.reply({ content: '❌ Not eligible for vacancy or range full.', ephemeral: true });
            }

            const spot = lbIndex + 1;
            const range = spot <= 10 ? 1 : (spot <= 30 ? 2 : 3);
            const tierMin = spot <= 10 ? 1 : (spot <= 30 ? 11 : 31);
            const options = [];

            let filledFound = 0;
            for (let targetSpot = spot - 1; targetSpot >= tierMin && filledFound < range; targetSpot--) {
                const targetId = db.leaderboard[targetSpot - 1];
                if (!targetId) continue;
                const tp = getProfile(targetId);
                if (tp) {
                    const labelName = tp.displayName && tp.displayName !== tp.robloxUsername
                        ? `${tp.displayName} (${tp.robloxUsername})`
                        : tp.robloxUsername;
                    options.push({ label: `#${targetSpot} ${labelName}`.slice(0, 100), value: targetId });
                    filledFound++;
                }
            }

            if (options.length === 0) return interaction.reply({ content: '❌ No valid targets in range.', ephemeral: true });
            const select = new StringSelectMenuBuilder().setCustomId('select_challenge').setPlaceholder('Select who to challenge...').addOptions(options);
            return interaction.reply({ content: `You are **#${spot}**, you can challenge:`, components: [new ActionRowBuilder().addComponents(select)], ephemeral: true });
        }

        if (customId.startsWith('btn_del_ticket_')) {
            const targetId = customId.split('_')[3];
            if (!isRef) return interaction.reply({ content: '❌ Refs only.', ephemeral: true });
            const modal = new ModalBuilder().setCustomId(`modal_del_${targetId}`).setTitle('Delete Ticket Reason');
            const input = new TextInputBuilder().setCustomId('reason').setLabel('Reason').setStyle(TextInputStyle.Paragraph).setRequired(true);
            modal.addComponents(new ActionRowBuilder().addComponents(input));
            return interaction.showModal(modal);
        }
    }

    // ---------- MODALS ----------
    if (interaction.isModalSubmit()) {
        const { customId, member, channel } = interaction;

        if (customId === 'modal_confirm_create') {
            if (interaction.fields.getTextInputValue('confirm_code') !== pendingCreate[user.id]) return interaction.reply({ content: '❌ Incorrect code.', ephemeral: true });
            await interaction.deferReply({ ephemeral: true });
            delete pendingCreate[user.id]; db.leaderboard = Array(50).fill(null); saveData();
            await updateLB(null, true);
            await syncLeaderboardRoles();
            await logAction(guild, user.id, 'Command: /create (Wipe)', 'Wiped leaderboard and reset slots.', '#E74C3C');
            return interaction.editReply({ content: '✅ Leaderboard wiped.' });
        }

        if (customId === 'modal_verify') {
            const rbxName = interaction.fields.getTextInputValue('rbx_input');
            await interaction.deferReply({ ephemeral: true });
            const rbxData = await fetchRobloxData(rbxName);
            if (!rbxData) return interaction.editReply('❌ Roblox user not found.');
            const code = generateCode(); db.pendingVerifications[user.id] = { code, rbxData, synced: getSyncedRoles(member) }; saveData();
            const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('btn_verify_final').setLabel('Verify Now').setStyle(ButtonStyle.Success));
            return interaction.editReply({ content: `🔑 Put this in your Roblox Bio: \`${code}\`\nClick below to finish.`, components: [row] });
        }

        if (customId.startsWith('modal_del_')) {
            const targetId = customId.split('_')[2];
            const reason = interaction.fields.getTextInputValue('reason');
            await interaction.reply({ content: `Deleting ticket...`, ephemeral: true });
            await logAction(guild, user.id, 'Delete Ticket', `Channel: **#${channel.name}** | Reason: ${reason}`, '#E74C3C');
            const ticket = db.tickets[targetId];
            if (ticket) {
                const d = getProfile(ticket.defenderId);
                if (d) {
                    d.status = 'Challengeable';
                    const dSpot = db.leaderboard.indexOf(d.id);
                    if (dSpot !== -1) await updateLB([dSpot]);
                }
                delete db.tickets[targetId]; saveData();
            }
            await channel.delete().catch(() => {});
        }
    }

    // ---------- SELECT MENUS ----------
    if (interaction.isStringSelectMenu() && interaction.customId === 'select_challenge') {
        const targetId = interaction.values[0];
        const challengerProfile = getProfileByDiscord(user.id); 
        const targetProfile = getProfile(targetId);
        const cSpot = db.leaderboard.indexOf(challengerProfile.id) + 1; 
        const dSpot = db.leaderboard.indexOf(targetId) + 1;
        await interaction.deferReply({ ephemeral: true });
        
        const challengerMember = await guild.members.fetch(challengerProfile.discordId).catch(() => null);
        const targetMember = await guild.members.fetch(targetProfile.discordId).catch(() => null);

        const channelName = `${cSpot}-vs-${dSpot}`.toLowerCase().replace(/[^a-z0-9-]/g, '');
        
        const overwrites = [
            { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] }
        ];

        if (challengerMember) overwrites.push({ id: challengerMember.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] });
        if (targetMember) overwrites.push({ id: targetMember.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] });
        if (CONFIG.REF_ROLE) overwrites.push({ id: CONFIG.REF_ROLE, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] });

        const ticketCh = await guild.channels.create({
            name: channelName, 
            parent: CONFIG.TICKET_CATEGORY,
            permissionOverwrites: overwrites
        });

        db.tickets[ticketCh.id] = { challengerId: challengerProfile.id, defenderId: targetId };
        targetProfile.status = 'Being Challenged'; 
        saveData();
        if (dSpot > 0) await updateLB([dSpot - 1]);

        await logAction(guild, user.id, 'Challenge Created', `Challenger: **${challengerProfile.robloxUsername}** (#${cSpot}) vs Defender: **${targetProfile.robloxUsername}** (#${dSpot})\nTicket: <#${ticketCh.id}>`, '#F1C40F');

        const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`btn_del_ticket_${ticketCh.id}`).setLabel('DELETE').setStyle(ButtonStyle.Danger));
        await ticketCh.send({ content: `<@${targetProfile.discordId}> Your spot #${dSpot}\nID: ${targetProfile.id}\n\nis being challenged by <@${challengerProfile.discordId}> : (#${cSpot})\nChallenger ID: ${challengerProfile.id}\n\nDiscuss time below\n||<@&${CONFIG.REF_ROLE}>||`, components: [row] });
        return interaction.editReply(`✅ Ticket created: <#${ticketCh.id}>`);
    }
});

// ---------- Global Error Safety ----------
process.on('unhandledRejection', error => {
    console.error('Unhandled promise rejection:', error);
});

client.login(process.env.TOKEN);