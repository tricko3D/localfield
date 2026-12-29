import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import { isMode } from "./config.ts";
import type { GateDb } from "./db.ts";
import type { JobService } from "./jobs.ts";
import type { EnvConfig, GateConfigFile, JobRecord, Mode, UserRecord } from "./types.ts";

export interface DiscordBridge {
  start(): Promise<void>;
  stop(): Promise<void>;
  notifyPending(job: JobRecord, user: UserRecord): Promise<void>;
  notifyStatus(job: JobRecord, user: UserRecord): Promise<void>;
}

export function createDiscordBridge(opts: {
  env: EnvConfig;
  db: GateDb;
  jobs: JobService;
  getConfig: () => GateConfigFile;
  setOverride: (mode: Mode | null) => void;
}): DiscordBridge | null {
  if (!opts.env.discordToken || !opts.env.discordOwnerId) return null;

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  const commands = [
    new SlashCommandBuilder()
      .setName("queue")
      .setDescription("Show the LocalField queue"),
    new SlashCommandBuilder()
      .setName("mode")
      .setDescription("Show or set the approval mode")
      .addStringOption((o) =>
        o
          .setName("set")
          .setDescription("Override mode, or clear")
          .addChoices(
            { name: "manual", value: "manual" },
            { name: "hours", value: "hours" },
            { name: "open", value: "open" },
            { name: "closed", value: "closed" },
            { name: "clear override", value: "clear" },
          ),
      ),
    new SlashCommandBuilder()
      .setName("approve")
      .setDescription("Approve a pending job")
      .addStringOption((o) => o.setName("job_id").setDescription("Job id").setRequired(true)),
    new SlashCommandBuilder()
      .setName("reject")
      .setDescription("Reject a pending job")
      .addStringOption((o) => o.setName("job_id").setDescription("Job id").setRequired(true)),
  ].map((c) => c.toJSON());

  function ownerOnly(userId: string): boolean {
    return userId === opts.env.discordOwnerId;
  }

  async function sendOwner(payload: { embeds?: EmbedBuilder[]; components?: ActionRowBuilder<ButtonBuilder>[]; content?: string }) {
    if (opts.env.discordChannelId) {
      const channel = await client.channels.fetch(opts.env.discordChannelId);
      if (channel && "send" in channel) {
        await channel.send(payload);
        return;
      }
    }
    const owner = await client.users.fetch(opts.env.discordOwnerId);
    await owner.send(payload);
  }

  function pendingMessage(job: JobRecord, user: UserRecord) {
    const embed = new EmbedBuilder()
      .setTitle("LocalField job to approve")
      .setDescription(job.promptPreview || "(no prompt)")
      .addFields(
        { name: "Job", value: job.id, inline: true },
        { name: "User", value: `${user.name} (${user.login})`, inline: true },
        { name: "Template", value: job.template, inline: true },
      )
      .setColor(0xe8a04a);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`approve:${job.id}`).setLabel("Approve").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`reject:${job.id}`).setLabel("Reject").setStyle(ButtonStyle.Danger),
    );
    return { embeds: [embed], components: [row] };
  }

  async function handleCommand(interaction: ChatInputCommandInteraction) {
    if (!ownerOnly(interaction.user.id)) {
      await interaction.reply({ content: "Owner only.", ephemeral: true });
      return;
    }
    if (interaction.commandName === "queue") {
      const jobs = opts.db.listJobs({ status: ["pending", "approved", "running"], limit: 15 });
      const lines = jobs.length
        ? jobs.map((j) => `• ${j.id} ${j.status} ${j.template} — ${j.promptPreview}`).join("\n")
        : "Queue is empty.";
      await interaction.reply({ content: lines, ephemeral: true });
      return;
    }
    if (interaction.commandName === "mode") {
      const set = interaction.options.getString("set");
      if (set === "clear") opts.setOverride(null);
      else if (set && isMode(set)) opts.setOverride(set);
      const cfg = opts.getConfig();
      await interaction.reply({
        content: `Override: ${cfg.override ?? "none"}`,
        ephemeral: true,
      });
      return;
    }
    if (interaction.commandName === "approve") {
      const job = opts.jobs.approve(interaction.options.getString("job_id", true));
      await interaction.reply({ content: `Approved ${job.id}`, ephemeral: true });
      return;
    }
    if (interaction.commandName === "reject") {
      const job = opts.jobs.reject(interaction.options.getString("job_id", true), "Rejected from Discord");
      await interaction.reply({ content: `Rejected ${job.id}`, ephemeral: true });
    }
  }

  async function handleButton(interaction: ButtonInteraction) {
    if (!ownerOnly(interaction.user.id)) {
      await interaction.reply({ content: "Owner only.", ephemeral: true });
      return;
    }
    const [action, jobId] = interaction.customId.split(":");
    try {
      if (action === "approve") opts.jobs.approve(jobId);
      if (action === "reject") opts.jobs.reject(jobId, "Rejected from Discord");
      await interaction.update({
        content: `${action === "approve" ? "Approved" : "Rejected"} ${jobId}`,
        embeds: [],
        components: [],
      });
    } catch (err) {
      await interaction.reply({
        content: err instanceof Error ? err.message : "Action failed",
        ephemeral: true,
      });
    }
  }

  return {
    async start() {
      const rest = new REST({ version: "10" }).setToken(opts.env.discordToken);
      const app = await client.application?.fetch().catch(() => null);
      client.once(Events.ClientReady, async (ready) => {
        const appId = ready.application.id;
        if (opts.env.discordGuildId) {
          await rest.put(Routes.applicationGuildCommands(appId, opts.env.discordGuildId), { body: commands });
        } else {
          await rest.put(Routes.applicationCommands(appId), { body: commands });
        }
        console.log(`Discord bot ready as ${ready.user.tag}`);
      });
      client.on(Events.InteractionCreate, async (interaction) => {
        try {
          if (interaction.isChatInputCommand()) await handleCommand(interaction);
          if (interaction.isButton()) await handleButton(interaction);
        } catch (err) {
          console.error("Discord interaction failed", err);
        }
      });
      await client.login(opts.env.discordToken);
      void app;
    },
    async stop() {
      client.destroy();
    },
    async notifyPending(job, user) {
      try {
        await sendOwner(pendingMessage(job, user));
      } catch (err) {
        console.error("Discord notify pending failed", err);
      }
    },
    async notifyStatus(job, user) {
      if (!user.discordId) return;
      if (!["approved", "rejected", "completed", "failed", "cancelled"].includes(job.status)) return;
      try {
        const friend = await client.users.fetch(user.discordId);
        await friend.send(`Job ${job.id} is now **${job.status}**.`);
      } catch (err) {
        console.error("Discord friend notify failed", err);
      }
    },
  };
}
