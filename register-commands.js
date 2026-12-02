require('dotenv').config();
const { SlashCommandBuilder, REST, Routes } = require('discord.js');

// ← 改成你的 Application ID
const APP_ID = '1503698387688751225';
const GUILD_ID = '1511362288790016121';

const commands = [
    new SlashCommandBuilder()
        .setName('create')
        .setDescription('Create/overwrite the leaderboard in this channel')
        .addIntegerOption(o => o.setName('range')
            .setDescription('Starting rank (1, 11, 21, ..., 91)')
            .setRequired(true)
            .addChoices(
                { name: '1-10', value: 1 },
                { name: '11-20', value: 11 },
                { name: '21-30', value: 21 },
                { name: '31-40', value: 31 },
                { name: '41-50', value: 41 },
                { name: '51-60', value: 51 },
                { name: '61-70', value: 61 },
                { name: '71-80', value: 71 },
                { name: '81-90', value: 81 },
                { name: '91-100', value: 91 }
            )),
    new SlashCommandBuilder()
        .setName('setrank')
        .setDescription('Fill a rank with player data')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-10 within the current range)').setRequired(true).setMinValue(1).setMaxValue(10))
        .addUserOption(o => o.setName('user').setDescription('Discord user to ping').setRequired(true))
        .addStringOption(o => o.setName('roblox_username').setDescription('Roblox username').setRequired(true))
        .addStringOption(o => o.setName('stage_text')
            .setDescription('Stage')
            .setRequired(true)
            .addChoices(
                { name: 'Stage 0', value: 'Stage 0' },
                { name: 'Stage 1-High', value: 'Stage 1-High' },
                { name: 'Stage 1-Mid', value: 'Stage 1-Mid' },
                { name: 'Stage 1-Low', value: 'Stage 1-Low' },
                { name: 'Stage 2-High', value: 'Stage 2-High' },
                { name: 'Stage 2-Mid', value: 'Stage 2-Mid' },
                { name: 'Stage 2-Low', value: 'Stage 2-Low' },
                { name: 'Stage 3', value: 'Stage 3' }
            ))
        .addStringOption(o => o.setName('region')
            .setDescription('Region')
            .setRequired(true)
            .addChoices(
                { name: 'SG', value: 'SG' },
                { name: 'IND', value: 'IND' },
                { name: 'JP', value: 'JP' }
            ))
        .addStringOption(o => o.setName('country').setDescription('Country').setRequired(true))
        .addStringOption(o => o.setName('devices')
            .setDescription('Devices (PC/Mobile/Console)')
            .setRequired(false)
            .addChoices(
                { name: 'PC', value: 'PC' },
                { name: 'Mobile', value: 'Mobile' },
                { name: 'Console', value: 'Console' }
            ))
        .addStringOption(o => o.setName('status')
            .setDescription('Status')
            .setRequired(false)
            .addChoices(
                { name: 'Challengeable', value: 'Challengeable' },
                { name: 'LOA', value: 'LOA' }
            ))
        .addStringOption(o => o.setName('wins').setDescription('Number of wins').setRequired(false))
        .addStringOption(o => o.setName('losses').setDescription('Number of losses').setRequired(false))
        .addStringOption(o => o.setName('name').setDescription('Display name next to the rank').setRequired(true))
        .addStringOption(o => o.setName('image_url').setDescription('Image URL for thumbnail').setRequired(false))
        .addAttachmentOption(o => o.setName('image_file').setDescription('Or upload an image file directly').setRequired(false)),
    new SlashCommandBuilder()
        .setName('editrank')
        .setDescription('Edit an existing rank (empty fields keep their current value)')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-10 within the current range)').setRequired(true).setMinValue(1).setMaxValue(10))
        .addUserOption(o => o.setName('user').setDescription('Change Discord user').setRequired(false))
        .addStringOption(o => o.setName('roblox_username').setDescription('Change Roblox username').setRequired(false))
        .addStringOption(o => o.setName('stage_text')
            .setDescription('Change Stage')
            .setRequired(false)
            .addChoices(
                { name: 'Stage 0', value: 'Stage 0' },
                { name: 'Stage 1-High', value: 'Stage 1-High' },
                { name: 'Stage 1-Mid', value: 'Stage 1-Mid' },
                { name: 'Stage 1-Low', value: 'Stage 1-Low' },
                { name: 'Stage 2-High', value: 'Stage 2-High' },
                { name: 'Stage 2-Mid', value: 'Stage 2-Mid' },
                { name: 'Stage 2-Low', value: 'Stage 2-Low' },
                { name: 'Stage 3', value: 'Stage 3' }
            ))
        .addStringOption(o => o.setName('region')
            .setDescription('Change Region')
            .setRequired(false)
            .addChoices(
                { name: 'SG', value: 'SG' },
                { name: 'IND', value: 'IND' },
                { name: 'JP', value: 'JP' }
            ))
        .addStringOption(o => o.setName('country').setDescription('Change Country').setRequired(false))
        .addStringOption(o => o.setName('devices')
            .setDescription('Change Devices')
            .setRequired(false)
            .addChoices(
                { name: 'PC', value: 'PC' },
                { name: 'Mobile', value: 'Mobile' },
                { name: 'Console', value: 'Console' }
            ))
        .addStringOption(o => o.setName('status')
            .setDescription('Change Status')
            .setRequired(false)
            .addChoices(
                { name: 'Challengeable', value: 'Challengeable' },
                { name: 'LOA', value: 'LOA' }
            ))
        .addStringOption(o => o.setName('wins').setDescription('Change Wins').setRequired(false))
        .addStringOption(o => o.setName('losses').setDescription('Change Losses').setRequired(false))
        .addStringOption(o => o.setName('name').setDescription('Change display name next to the rank').setRequired(false))
        .addStringOption(o => o.setName('image_url').setDescription('Change image URL').setRequired(false))
        .addAttachmentOption(o => o.setName('image_file').setDescription('Change image file').setRequired(false)),
    new SlashCommandBuilder()
        .setName('swaprank')
        .setDescription('Swap the data of two ranks')
        .addIntegerOption(o => o.setName('rank1').setDescription('First rank (1-10)').setRequired(true).setMinValue(1).setMaxValue(10))
        .addIntegerOption(o => o.setName('rank2').setDescription('Second rank (1-10)').setRequired(true).setMinValue(1).setMaxValue(10)),
    new SlashCommandBuilder()
        .setName('resetrank')
        .setDescription('Clear a rank (set to Vacant)')
        .addIntegerOption(o => o.setName('rank').setDescription('Rank number (1-10)').setRequired(true).setMinValue(1).setMaxValue(10)),
    new SlashCommandBuilder()
        .setName('refresh')
        .setDescription('Update the leaderboard appearance to the latest style'),
    new SlashCommandBuilder()
        .setName('view')
        .setDescription('View current leaderboard data (ephemeral)')
];

const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);

(async () => {
    try {
        console.log('正在上傳選單指令...');
        await rest.put(Routes.applicationGuildCommands(APP_ID, GUILD_ID), { body: commands });
        console.log('✅ 指令已上傳，選單立刻生效！');
    } catch (error) {
        console.error('上傳失敗:', error);
    }
})();