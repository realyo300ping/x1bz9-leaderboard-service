require('dotenv').config();
// Simple HTTP server for Fly.io health checks
const http = require('http');
const server = http.createServer((req, res) => {
    res.writeHead(200);
    res.end('Bot is running');
});
server.listen(8080, () => console.log('Health server on port 8080'));
const { Client, GatewayIntentBits, EmbedBuilder, SlashCommandBuilder } = require('discord.js');
const fs = require('fs');

const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages]
});

// ---------- Data storage ----------
const DATA_FILE = './leaderboardData.json';
let leaderboardData = {};

function loadData() {
    try {
        leaderboardData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch {
        leaderboardData = {};
    }
}
function saveData() {
    fs.writeFileSync(DATA_FILE, JSON.stringify(leaderboardData, null, 2));
}
loadData();

// ---------- Helper: generate 10 embeds ----------
function buildEmbeds(ranks) {
    const embeds = [];
    for (let i = 0; i < 10; i++) {
        const r = ranks[i] || {};
        const isVacant = !r.userId && !r.robloxUsername && !r.stageRoleId;
        const embed = new EmbedBuilder()
            .setTitle(`Rank #${i + 1}`)
            .setDescription(
                `**Name:** ${r.userId ? `<@${r.userId}>` : 'Vacant'}\n` +
                `**Roblox Username:** ${r.robloxUsername || 'Vacant'}\n` +
                `**Stage:** ${r.stageRoleId ? `<@&${r.stageRoleId}>` : 'Vacant'}`
            )
            .setColor(isVacant ? '#808080' : '#5865F2');
        if (r.imageURL) {
            embed.setThumbnail(r.imageURL);
        }
        embeds.push(embed);
    }
    return embeds;
}

// ---------- Get or create guild data ----------
function getGuildData(guildId) {
    if (!leaderboardData[guildId]) {
        leaderboardData[guildId] = {
            messageId: null,
            channelId: null,
            ranks: Array.from({ length: 10 }, () => ({
                userId: null,
                robloxUsername: null,
                stageRoleId: null,
                imageURL: null
            }))
        };
    }
    return leaderboardData[guildId];
}

// ---------- Register slash commands ----------
const commands = [
    new SlashCommandBuilder()
        .setName('lb')
        .setDescription('Leaderboard management')
        .addSubcommand(sub => sub.setName('create').setDescription('Create/overwrite the leaderboard message'))
        .addSubcommand(sub => sub
            .setName('setrank')
            .setDescription('Fill a rank with player data')
            .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-10)').setRequired(true).setMinValue(1).setMaxValue(10))
            .addUserOption(o => o.setName('user').setDescription('Discord user to ping').setRequired(true))
            .addStringOption(o => o.setName('roblox_username').setDescription('Roblox username').setRequired(true))
            .addRoleOption(o => o.setName('stage_role').setDescription('Role to ping for stage').setRequired(true))
            .addStringOption(o => o.setName('image_url').setDescription('Image URL for thumbnail (optional)').setRequired(false))
            .addAttachmentOption(o => o.setName('image_file').setDescription('Or upload an image file directly').setRequired(false))
        )
        .addSubcommand(sub => sub
            .setName('swaprank')
            .setDescription('Swap the data of two ranks')
            .addIntegerOption(o => o.setName('rank1').setDescription('First rank').setRequired(true).setMinValue(1).setMaxValue(10))
            .addIntegerOption(o => o.setName('rank2').setDescription('Second rank').setRequired(true).setMinValue(1).setMaxValue(10))
        )
        .addSubcommand(sub => sub
            .setName('resetrank')
            .setDescription('Clear a rank (set to Vacant)')
            .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-10)').setRequired(true).setMinValue(1).setMaxValue(10))
        )
        .addSubcommand(sub => sub.setName('view').setDescription('View current leaderboard data (ephemeral)'))
];

client.once('ready', async () => {
    console.log(`✅ Logged in as ${client.user.tag}`);
    // Register commands – change to guild-specific for instant testing:
    // const guild = client.guilds.cache.get('YOUR_SERVER_ID');
    // if (guild) await guild.commands.set(commands);
    await client.application.commands.set(commands);
    console.log('Slash commands registered.');
});

client.on('interactionCreate', async interaction => {
    if (!interaction.isCommand() || interaction.commandName !== 'lb') return;
    const guildId = interaction.guildId;
    const data = getGuildData(guildId);

    async function updateBoard() {
        if (!data.messageId || !data.channelId) return;
        try {
            const channel = await client.channels.fetch(data.channelId);
            const msg = await channel.messages.fetch(data.messageId);
            const embeds = buildEmbeds(data.ranks);
            await msg.edit({ embeds });
        } catch (err) {
            console.error('Failed to edit board:', err);
        }
    }

    async function deleteOldBoard() {
        if (!data.messageId || !data.channelId) return;
        try {
            const channel = await client.channels.fetch(data.channelId);
            const msg = await channel.messages.fetch(data.messageId);
            await msg.delete();
        } catch {}
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'create') {
        await interaction.deferReply({ ephemeral: true });
        await deleteOldBoard();
        const channel = interaction.channel;
        const embeds = buildEmbeds(data.ranks);
        const msg = await channel.send({ embeds });
        data.messageId = msg.id;
        data.channelId = channel.id;
        saveData();
        await interaction.editReply('✅ Leaderboard created!');
        return;
    }

    if (sub === 'setrank') {
        const rank = interaction.options.getInteger('rank') - 1;
        const user = interaction.options.getUser('user');
        const robloxUsername = interaction.options.getString('roblox_username');
        const stageRole = interaction.options.getRole('stage_role');

        // --- Image: URL or file upload ---
        let imageURL = interaction.options.getString('image_url') || null;
        const attachment = interaction.options.getAttachment('image_file');

        if (attachment) {
            if (!attachment.contentType?.startsWith('image/')) {
                return interaction.reply({ content: '❌ Uploaded file must be an image.', ephemeral: true });
            }
            imageURL = attachment.url; // Direct link to uploaded file
        }

        // Optional validation for provided URL
        if (imageURL && !/^https?:\/\/.+\.(png|jpg|jpeg|gif|webp)(\?.*)?$/i.test(imageURL)) {
            return interaction.reply({ content: '❌ Image URL must be a direct image link (ending with png, jpg, etc.).', ephemeral: true });
        }

        data.ranks[rank] = {
            userId: user.id,
            robloxUsername,
            stageRoleId: stageRole.id,
            imageURL
        };
        saveData();
        await updateBoard();
        await interaction.reply({ content: `✅ Rank #${rank + 1} set to ${user}.`, ephemeral: true });
        return;
    }

    if (sub === 'swaprank') {
        const r1 = interaction.options.getInteger('rank1') - 1;
        const r2 = interaction.options.getInteger('rank2') - 1;
        if (r1 === r2) return interaction.reply({ content: '❌ Ranks must be different.', ephemeral: true });

        const temp = { ...data.ranks[r1] };
        data.ranks[r1] = { ...data.ranks[r2] };
        data.ranks[r2] = temp;
        saveData();
        await updateBoard();
        await interaction.reply({ content: `✅ Swapped rank #${r1 + 1} and #${r2 + 1}.`, ephemeral: true });
        return;
    }

    if (sub === 'resetrank') {
        const rank = interaction.options.getInteger('rank') - 1;
        data.ranks[rank] = { userId: null, robloxUsername: null, stageRoleId: null, imageURL: null };
        saveData();
        await updateBoard();
        await interaction.reply({ content: `✅ Rank #${rank + 1} set to Vacant.`, ephemeral: true });
        return;
    }

    if (sub === 'view') {
        await interaction.deferReply({ ephemeral: true });
        const lines = data.ranks.map((r, i) => {
            if (!r.userId) return `#${i + 1}: Vacant`;
            return `#${i + 1}: <@${r.userId}> | Roblox: ${r.robloxUsername} | Stage: <@&${r.stageRoleId}> | Image: ${r.imageURL || 'none'}`;
        }).join('\n');
        await interaction.editReply(`**Current leaderboard:**\n${lines}`);
    }
});

client.login(process.env.TOKEN);