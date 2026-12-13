import * as Phaser from 'phaser';
import type { StrategicLocation } from '../../world/StrategicLocations.ts';
import type {
    CampaignZone,
    WorldTile
} from '../../world/WorldGenerator.ts';
import {
    COLORS,
    DEPTH,
    REGION_COLORS,
    SETTLEMENT_META,
    TERRAIN_META,
    TEXT,
    UI_LAYOUT,
    formatCoordinates,
    formatDefence,
    formatIndex,
    formatMovement
} from './Theme.ts';
import {
    drawArmyGlyph,
    drawCompass,
    drawSettlementGlyph,
    drawTerrainGlyph
} from './UiIcons.ts';
import { PanelKit, type PanelChip } from './PanelKit.ts';
import { RecruitmentPanel } from './RecruitmentPanel.ts';
import { UiButton } from './UiButton.ts';
import { armyStatusColor, describeArmyStatus } from './ArmyStatus.ts';
import type { FactionId } from '../../world/SettlementControl.ts';
import { charterFactionName } from '../../world/CharterChapter.ts';
import type {
    HudCallbacks,
    HudState,
    HudRecruitmentState,
    HudSettlementContext
} from './HudTypes.ts';
import type { RegionalKnowledge } from '../../world/RegionalKnowledge.ts';
import type { RegionalTrait } from '../../world/RegionalIdentity.ts';

const PANEL_HEIGHT = UI_LAYOUT.panelHeight;
const CONTENT_X = 18;
const CONTENT_WIDTH = UI_LAYOUT.panelWidth - 36;
const CONTENT_RIGHT = CONTENT_X + CONTENT_WIDTH;

/** Contextual dossier: campaign overview, territory, settlement or army. */
export class Inspector {
    private readonly scene: Phaser.Scene;
    private readonly root: Phaser.GameObjects.Container;
    private readonly chrome: Phaser.GameObjects.Graphics;
    private readonly content: Phaser.GameObjects.Container;
    private readonly claimButton: UiButton;
    private readonly recruitButton: UiButton;
    private readonly recruitmentPanel: RecruitmentPanel;
    private footerText?: Phaser.GameObjects.Text;
    private rules?: Phaser.GameObjects.Graphics;

    constructor(scene: Phaser.Scene, callbacks: HudCallbacks) {
        this.scene = scene;
        this.root = scene.add
            .container(UI_LAYOUT.panelX, UI_LAYOUT.panelY)
            .setScrollFactor(0)
            .setDepth(DEPTH.hud);
        this.chrome = scene.add.graphics();
        this.content = scene.add.container(0, 0);
        this.claimButton = new UiButton(
            scene,
            CONTENT_X,
            PANEL_HEIGHT - 32,
            CONTENT_WIDTH,
            24,
            'Claim settlement',
            callbacks.onClaimSettlement,
            'accent'
        );
        this.claimButton.setVisible(false);
        this.claimButton.setEnabled(false);
        this.recruitButton = new UiButton(
            scene,
            CONTENT_X,
            PANEL_HEIGHT - 32,
            CONTENT_WIDTH,
            24,
            'Confirm recruitment',
            callbacks.onConfirmRecruitment,
            'accent'
        );
        this.recruitButton.setVisible(false);
        this.recruitButton.setEnabled(false);
        this.recruitmentPanel = new RecruitmentPanel(
            scene,
            CONTENT_X,
            CONTENT_WIDTH,
            callbacks.onSelectRecruitmentUnit
        );
        this.root.add([
            this.chrome,
            this.content,
            this.recruitmentPanel.container,
            this.claimButton.container,
            this.recruitButton.container
        ]);
        this.drawFrame();
    }

    render(state: HudState): void {
        this.recruitmentPanel.hide();
        this.content.removeAll(true);

        const rules = this.scene.add.graphics();
        this.rules = rules;
        this.content.add(rules);

        const kit = new PanelKit(
            this.scene,
            this.content,
            rules,
            CONTENT_X,
            CONTENT_WIDTH
        );

        if (state.armySelected) {
            this.renderArmyPanel(kit, state);
        } else if (state.settlement && state.tile) {
            this.renderSettlementPanel(kit, state);
        } else if (state.tile) {
            this.renderTilePanel(kit, state);
        } else {
            this.renderOverviewPanel(kit, state);
        }

        const footer = state.armySelected
            ? 'ESC  CANCEL COMMAND'
            : state.tile ? 'ESC  CLEAR SELECTION' : 'SELECT A TILE OR BANNER';

        this.footerText = kit.text(
            CONTENT_X,
            PANEL_HEIGHT - 26,
            footer,
            8,
            TEXT.muted,
            'body',
            { letterSpacing: 1.3 }
        );

        const claimable = state.settlementContext?.control.claimable === true;
        const selectedOption = state.recruitment.options.find(option =>
            option.selected
        );
        const recruiting = state.armySelected &&
            state.recruitment.status === 'available';
        const showRecruitConfirm = recruiting && !!selectedOption;
        const anyAffordable = state.recruitment.options.some(
            option => option.affordable
        );

        this.claimButton.setEnabled(claimable);
        this.claimButton.setVisible(claimable);
        this.recruitButton.setVisible(showRecruitConfirm);
        this.recruitButton.setEnabled(
            showRecruitConfirm && state.recruitment.canConfirm
        );
        if (showRecruitConfirm) {
            this.recruitButton.setLabel(
                `Confirm · ${selectedOption.cost} Supplies`
            );
        }
        this.footerText.setText(
            recruiting && !showRecruitConfirm
                ? anyAffordable
                    ? 'SELECT A UNIT TO RECRUIT'
                    : 'INSUFFICIENT SUPPLIES'
                : footer
        );
        this.footerText.setVisible(!claimable && !showRecruitConfirm);
    }

    getRenderables(): Phaser.GameObjects.GameObject[] {
        return [this.root];
    }

    destroy(): void {
        this.root.destroy(true);
    }

    private renderOverviewPanel(kit: PanelKit, state: HudState): void {
        const regions: CampaignZone[] = [
            'Western homeland',
            'Neutral frontier',
            'Eastern homeland'
        ];
        const terrains = [
            'Grassland',
            'Forest',
            'Mountain',
            'Water'
        ] as const;
        const widestRegion = Math.max(
            1,
            ...regions.map(region =>
                state.world.settlementsByRegion[region]
            )
        );

        let y = kit.header(
            18,
            'CAMPAIGN',
            'Strategic Overview',
            `${state.world.settlementCount} settlements · ` +
            `${state.world.armyCount} army banner`,
            {
                color: COLORS.brassDim,
                glyph: (graphics, x, y2, size) =>
                    drawCompass(graphics, x, y2, size, COLORS.brass)
            }
        );

        y = kit.section(y, 'WORLD');
        y = kit.row(y, 'Campaign round', String(state.world.round).padStart(2, '0'));
        y = kit.row(
            y,
            'Supplies',
            state.world.lastSuppliesEarned === null
                ? String(state.world.supplies)
                : `${state.world.supplies} (+${state.world.lastSuppliesEarned} last)`,
            TEXT.accentBright
        );
        y = kit.row(y, 'Settlements', String(state.world.settlementCount));
        y = kit.row(y, 'Army banners', String(state.world.armyCount));

        y = kit.section(y, 'ARMY');
        y = kit.row(y, 'Banner', 'Army I');
        y = kit.row(
            y,
            'Movement',
            `${state.army.remainingMovement.toFixed(1)} / ` +
            `${state.army.movementAllowance.toFixed(1)} MP`
        );
        const overviewStatus = describeArmyStatus(
            state.army,
            state.armyAnimating,
            state.armyNextStepCost
        );
        y = kit.row(y, 'Status', overviewStatus.label, armyStatusColor(overviewStatus));

        y = kit.section(y, 'SETTLEMENTS BY REGION');

        for (const region of regions) {
            y = this.regionRow(kit, y, region, state, widestRegion);
        }

        const tiers = ['Hamlet', 'Village', 'Town'] as const;

        y = kit.section(y, 'SETTLEMENT TIERS');
        y = kit.chipRow(
            y,
            tiers.map(tier => ({
                label: `${tier} ${state.world.settlementsByType[tier]}`,
                color: SETTLEMENT_META[tier].color
            }))
        );

        y = kit.section(y, 'TERRAIN');

        for (const terrain of terrains) {
            const meta = TERRAIN_META[terrain];

            y = this.terrainRow(
                kit,
                y,
                terrain,
                `${meta.movement}  ·  ${meta.defence}`
            );
        }

        y = kit.section(y, 'FIELD NOTES');
        kit.paragraph(
            y,
            'Select a tile, settlement or army banner to open its dossier. ' +
            'Hover the map for terrain detail and a live route preview. ' +
            'Counts and turn values reflect the generated world.'
        );
    }

    private renderTilePanel(kit: PanelKit, state: HudState): void {
        const tile = state.tile;

        if (!tile) {
            return;
        }

        const settlement = state.settlement;
        let y = kit.header(
            18,
            settlement ? 'SETTLEMENT TERRITORY' : 'TERRITORY',
            tile.terrain,
            `${tile.campaignZone}  ·  ${formatCoordinates(tile.col, tile.row)}`,
            {
                color: TERRAIN_META[tile.terrain].color,
                glyph: (graphics, x, y2, size) =>
                    drawTerrainGlyph(
                        graphics,
                        tile.terrain,
                        x,
                        y2,
                        size,
                        TERRAIN_META[tile.terrain].color
                    )
            }
        );

        y = kit.chipRow(y, this.tileChips(tile, settlement));

        y = this.renderRegionalContext(kit, y, state.regionalContext, false);

        y = kit.section(y, 'MOVEMENT & DEFENCE');
        y = kit.row(y, 'Movement cost', formatMovement(tile.movementCost));
        y = kit.row(y, 'Defence', formatDefence(tile.defenceModifier));
        y = kit.row(y, 'Traversable', tile.traversable ? 'Yes' : 'No');

        y = kit.section(y, 'TERRAIN PROFILE');
        y = kit.meter(
            y,
            'Elevation',
            `${formatIndex(tile.elevation)} / 100`,
            tile.elevation,
            COLORS.brass
        );
        y = kit.meter(
            y,
            'Slope',
            `${formatIndex(tile.slope)} / 100`,
            tile.slope,
            COLORS.terracotta
        );
        y = kit.meter(
            y,
            'Moisture',
            `${formatIndex(tile.moisture)} / 100`,
            tile.moisture,
            COLORS.verdigris
        );
        y = kit.meter(
            y,
            'Temperature',
            `${formatIndex(tile.temperature)} / 100`,
            tile.temperature,
            COLORS.ochre
        );

        y = kit.section(y, 'STRATEGIC NOTES');
        y = kit.note(y, this.describeTile(tile, settlement));

        if (settlement) {
            y = kit.section(y, 'SETTLEMENT');
            y = kit.row(y, 'Type', settlement.settlementType);
            y = kit.row(
                y,
                'Coordinates',
                formatCoordinates(settlement.col, settlement.row)
            );

            if (state.settlementContext) {
                y = kit.row(
                    y,
                    'Approaches',
                    String(state.settlementContext.approaches)
                );
            }
        }
    }

    private renderSettlementPanel(kit: PanelKit, state: HudState): void {
        const settlement = state.settlement;
        const tile = state.tile;

        if (!settlement || !tile) {
            return;
        }

        const meta = SETTLEMENT_META[settlement.settlementType];
        const context = state.settlementContext;
        const political = context?.political;
        let y = kit.header(
            18,
            'SETTLEMENT',
            political?.identity.name ?? settlement.settlementType,
            `${tile.campaignZone}  ·  ${formatCoordinates(settlement.col, settlement.row)}`,
            {
                color: meta.color,
                glyph: (graphics, x, y2, size) =>
                    drawSettlementGlyph(graphics, x, y2, size, meta.color)
            }
        );

        const chips: PanelChip[] = [
            { label: settlement.settlementType, color: meta.color },
            {
                label: tile.campaignZone,
                color: REGION_COLORS[tile.campaignZone]
            }
        ];

        if (context?.riverAccess) {
            chips.push({ label: 'River access', color: COLORS.verdigris });
        }

        if (context?.passAccess) {
            chips.push({ label: 'Pass access', color: COLORS.brass });
        }

        y = kit.chipRow(y, chips);

        y = this.renderRegionalContext(kit, y, state.regionalContext, true);

        const control = context?.control;
        const economy = context?.economy;

        y = kit.section(y, 'CONTROL');
        y = kit.row(
            y,
            'Controller',
            political ? charterFactionName(political.observation.controller) : 'Unknown',
            factionTextColor(control?.controller ?? null)
        );
        y = kit.row(
            y,
            'Observed army',
            political?.observation.occupants.map(charterFactionName).join(', ') || 'None'
        );
        y = kit.row(
            y,
            'Claim status',
            control?.claimable ? 'Claimable' : 'Not claimable',
            control?.claimable ? TEXT.verdigris : TEXT.muted
        );

        y = kit.section(y, 'ECONOMY');
        y = kit.row(
            y,
            'Development',
            `Level ${economy?.developmentLevel ?? 0}`
        );
        y = kit.row(
            y,
            'Supplies',
            control?.controller === 'player'
                ? `+${economy?.currentOutput ?? 0} / round`
                : `0 / round (+${economy?.potentialYield ?? 0} if claimed)`,
            control?.controller === 'player' ? TEXT.verdigris : TEXT.muted
        );

        y = kit.section(y, 'SITE');
        y = kit.row(y, 'Terrain', tile.terrain);
        if (context && settlement.geography) {
            const resources = settlement.geography.resources.filter(resource =>
                resource === 'freshwater' ? context.riverAccess :
                    resource === 'fisheries' ? context.coastalAccess : true);
            y = kit.row(y, 'Local resources', resources.join(', '));
        }
        y = kit.row(y, 'Movement cost', formatMovement(tile.movementCost));
        y = kit.row(y, 'Defence', formatDefence(tile.defenceModifier));
        y = kit.row(
            y,
            'Seen approaches',
            context ? String(context.approaches) : 'Unknown'
        );

        if (political?.identity.account) {
            const identity = political.identity;
            y = kit.section(y, 'CHARTER RECORD');
            y = kit.row(y, 'Affiliation', identity.affiliation ? 'Charter council' : 'None');
            if (identity.claims.length) {
                y = kit.row(y, 'Claims', identity.claims.map(charterFactionName).join(' / '));
            }
            kit.note(y, `${identity.purpose} ${identity.account} ${identity.significance}`);
            return;
        }

        y = kit.section(y, 'TERRAIN PROFILE');
        y = kit.meter(
            y,
            'Elevation',
            `${formatIndex(tile.elevation)} / 100`,
            tile.elevation,
            COLORS.brass
        );
        y = kit.meter(
            y,
            'Slope',
            `${formatIndex(tile.slope)} / 100`,
            tile.slope,
            COLORS.terracotta
        );
        y = kit.meter(
            y,
            'Moisture',
            `${formatIndex(tile.moisture)} / 100`,
            tile.moisture,
            COLORS.verdigris
        );
        y = kit.meter(
            y,
            'Temperature',
            `${formatIndex(tile.temperature)} / 100`,
            tile.temperature,
            COLORS.ochre
        );

        y = kit.section(y, 'NOTES');
        kit.note(y, this.describeSettlement(tile, settlement, context));
    }

    private renderArmyPanel(kit: PanelKit, state: HudState): void {
        const army = state.army;
        const order = army.movementOrder;
        const ratio = army.movementAllowance <= 0
            ? 0
            : Phaser.Math.Clamp(
                army.remainingMovement / army.movementAllowance,
                0,
                1
            );
        const status = describeArmyStatus(
            army,
            state.armyAnimating,
            state.armyNextStepCost
        );
        let y = kit.header(
            18,
            'COMMAND',
            'Army I',
            `${state.armyTile?.terrain ?? 'Unknown terrain'}  ·  ` +
            `${formatCoordinates(army.position.col, army.position.row)}`,
            {
                color: COLORS.oxblood,
                glyph: (graphics, x, y2, size) =>
                    drawArmyGlyph(
                        graphics,
                        x,
                        y2,
                        size,
                        COLORS.oxblood,
                        COLORS.parchment
                    )
            }
        );

        y = kit.meter(
            y,
            'Movement',
            `${army.remainingMovement.toFixed(1)} / ` +
            `${army.movementAllowance.toFixed(1)} MP`,
            ratio,
            COLORS.verdigris
        );

        y = kit.section(
            y,
            `FORCES · ${state.composition.totalUnits} UNITS`
        );

        if (state.composition.units.length === 0) {
            y = kit.row(y, 'Composition', 'No troops');
        } else {
            for (const unit of state.composition.units) {
                y = kit.row(
                    y,
                    unit.name,
                    `× ${unit.quantity}`,
                    TEXT.primary
                );
            }
        }

        const control = state.settlementContext?.control;

        if (state.settlement && control?.armyPresent) {
            y = kit.row(
                y,
                'Stationed at',
                state.settlementContext?.political.identity.name ?? state.settlement.settlementType,
                factionTextColor(control.controller)
            );
        }

        y = kit.section(y, 'STATUS');
        y = kit.row(
            y,
            'Status',
            status.label,
            armyStatusColor(status)
        );
        y = kit.row(
            y,
            'Position',
            formatCoordinates(army.position.col, army.position.row)
        );
        y = kit.row(y, 'Terrain', state.armyTile?.terrain ?? 'Unknown');

        y = this.renderRecruitment(kit, state, y);

        if (order) {
            y = kit.section(y, 'ROUTE');
            y = kit.row(
                y,
                'Destination',
                `${formatCoordinates(order.destination.col, order.destination.row)}` +
                ` · ${order.remainingRoute.length} steps`
            );
            y = kit.row(
                y,
                'Route',
                `${state.armyRemainingRouteCost === null
                    ? '—'
                    : `${state.armyRemainingRouteCost.toFixed(1)} MP`}` +
                ` · next ${formatMovement(state.armyNextStepCost)}`
            );
        }

        y = kit.section(y, 'COMMAND');
        y = kit.paragraph(y, status.guidance);

        if (state.routeStatus) {
            kit.text(
                CONTENT_X,
                Math.min(y + 2, PANEL_HEIGHT - 52),
                state.routeStatus,
                8,
                TEXT.muted,
                'body',
                {
                    wordWrapWidth: CONTENT_WIDTH,
                    lineSpacing: 2
                }
            );
        }
    }

    private renderRecruitment(
        kit: PanelKit,
        state: HudState,
        y: number
    ): number {
        const recruitment = state.recruitment;

        y = kit.section(y, 'RECRUITMENT');

        if (recruitment.status === 'unavailable') {
            return kit.paragraph(
                y,
                recruitmentReasonText(recruitment),
                TEXT.muted
            );
        }

        this.recruitmentPanel.show(y, recruitment);
        y += this.recruitmentPanel.height + 4;

        const selected = recruitment.options.find(option => option.selected);
        const affordable = recruitment.options.filter(
            option => option.affordable
        ).length;

        if (!selected) {
            return kit.paragraph(
                y,
                affordable > 0
                    ? `${affordable} of ${recruitment.options.length} unit ` +
                        'types affordable. Select one.'
                    : 'Insufficient Supplies for any unit type.',
                affordable > 0 ? TEXT.secondary : TEXT.muted
            );
        }

        const shortfall = selected.cost - recruitment.supplies;

        return kit.paragraph(
            y,
            shortfall > 0
                ? `${selected.name} requires ${shortfall} more Supplies.`
                : `${selected.name} selected · ` +
                    `${selected.cost} Supplies.`,
            shortfall > 0 ? TEXT.danger : TEXT.secondary
        );
    }

    private tileChips(
        tile: WorldTile,
        settlement: StrategicLocation | null
    ): PanelChip[] {
        const chips: PanelChip[] = [
            {
                label: tile.campaignZone,
                color: REGION_COLORS[tile.campaignZone]
            }
        ];

        if (settlement) {
            chips.push({
                label: settlement.settlementType,
                color: SETTLEMENT_META[settlement.settlementType].color
            });
        }

        if (tile.riverFlow > 0 || tile.riverTo !== null) {
            chips.push({ label: 'River', color: COLORS.verdigris });
        }

        if (tile.mountainPassId !== null) {
            chips.push({ label: 'Mountain pass', color: COLORS.brass });
        }

        if (!tile.traversable) {
            chips.push({ label: 'Impassable', color: COLORS.terracotta });
        }

        return chips;
    }

    private renderRegionalContext(
        kit: PanelKit,
        y: number,
        context: RegionalKnowledge | null,
        compact: boolean
    ): number {
        if (!context || context.tier === 'unknown') {
            return y;
        }

        y = kit.section(y, 'REGION');
        y = kit.row(y, 'Identity', context.displayName ?? 'Uncharted region');

        if (!compact) {
            y = kit.row(y, 'Observations', String(context.observedTileCount));
        }

        if (
            context.tier === 'encountered' ||
            context.primaryCharacter === null
        ) {
            return compact ? y : kit.paragraph(
                y,
                'More exploration is required before its character is known.',
                TEXT.muted
            );
        }

        const traits = [
            context.primaryCharacter,
            ...context.observedTraits.filter(trait =>
                trait !== context.primaryCharacter
            )
        ].slice(0, 3);
        y = kit.chipRow(y, traits.map(trait => ({
            label: regionalTraitLabel(trait),
            color: regionalTraitColor(trait)
        })));

        return compact ? y : kit.note(y, context.description);
    }

    private regionRow(
        kit: PanelKit,
        y: number,
        region: CampaignZone,
        state: HudState,
        widest: number
    ): number {
        const count = state.world.settlementsByRegion[region];
        const barWidth = 54;
        const barX = CONTENT_RIGHT - 74;

        kit.text(CONTENT_X + 11, y, region, 9, TEXT.secondary, 'body');
        kit.text(
            CONTENT_RIGHT,
            y,
            String(count),
            9.5,
            count > 0 ? TEXT.primary : TEXT.muted,
            'body',
            { originX: 1, originY: 0 }
        );

        const rules = this.rules;

        if (rules) {
            rules.fillStyle(REGION_COLORS[region], 0.95);
            rules.fillCircle(CONTENT_X + 3, y + 6, 3);
            rules.fillStyle(COLORS.panelDeep, 0.9);
            rules.fillRoundedRect(barX, y + 5, barWidth, 4, 2);
            rules.lineStyle(1, COLORS.lineSoft, 0.75);
            rules.strokeRoundedRect(barX, y + 5, barWidth, 4, 2);
            rules.fillStyle(REGION_COLORS[region], 0.55);
            rules.fillRoundedRect(
                barX,
                y + 5,
                Math.max(1, barWidth * (count / widest)),
                4,
                2
            );
        }

        return y + 19;
    }

    private terrainRow(
        kit: PanelKit,
        y: number,
        terrain: keyof typeof TERRAIN_META,
        value: string
    ): number {
        const meta = TERRAIN_META[terrain];
        const rules = this.rules;

        if (rules) {
            drawTerrainGlyph(
                rules,
                terrain,
                CONTENT_X + 5,
                y + 6,
                5,
                meta.color
            );
        }

        kit.text(CONTENT_X + 17, y, terrain, 9, TEXT.secondary, 'body');
        kit.text(
            CONTENT_RIGHT,
            y,
            value,
            8.5,
            TEXT.primary,
            'body',
            { originX: 1, originY: 0, align: 'right' }
        );

        return y + 19;
    }

    private describeTile(
        tile: WorldTile,
        settlement: StrategicLocation | null
    ): string {
        const parts: string[] = [
            `${tile.terrain} in the ${tile.campaignZone.toLowerCase()}.`
        ];

        if (tile.riverFlow > 0 || tile.riverTo !== null) {
            parts.push('A river crosses this tile.');
        }

        if (tile.mountainPassId !== null) {
            parts.push(
                tile.isMountainPass
                    ? 'A pass cuts through the range here.'
                    : 'This tile forms part of a mountain-pass corridor.'
            );
        } else if (tile.mountainRangeId !== null) {
            parts.push(`Part of mountain range ${tile.mountainRangeId + 1}.`);
        }

        if (settlement) {
            parts.push(
                `A ${settlement.settlementType.toLowerCase()} stands here.`
            );
        }

        if (tile.terrain === 'Water') {
            parts.push('Open water. Armies cannot cross.');
        } else if (!tile.traversable) {
            parts.push('Impassable to armies.');
        } else {
            parts.push('Traversable by armies.');
        }

        return parts.join(' ');
    }

    private describeSettlement(
        tile: WorldTile,
        settlement: StrategicLocation,
        context: HudSettlementContext | null
    ): string {
        const parts: string[] = [
            `A ${settlement.settlementType.toLowerCase()} in the ` +
            `${tile.campaignZone.toLowerCase()}.`
        ];

        if (context?.riverAccess) {
            parts.push('It has river access.');
        }

        if (context?.passAccess) {
            parts.push('It lies on a mountain-pass route.');
        }

        if (tile.defenceModifier > 0) {
            parts.push('The surrounding terrain favours defenders.');
        }

        if (context) {
            parts.push(`${context.approaches} accessible approaches.`);
        }

        return parts.join(' ');
    }

    private drawFrame(): void {
        const graphics = this.chrome;
        const width = UI_LAYOUT.panelWidth;
        const height = PANEL_HEIGHT;

        graphics.fillStyle(COLORS.shadow, 0.3);
        graphics.fillRoundedRect(4, 5, width, height, 6);
        graphics.fillStyle(COLORS.panel, 0.97);
        graphics.fillRoundedRect(0, 0, width, height, 6);
        graphics.lineStyle(1, COLORS.line, 0.95);
        graphics.strokeRoundedRect(0, 0, width, height, 6);
        graphics.lineStyle(1, COLORS.parchment, 0.1);
        graphics.lineBetween(14, 1, width - 14, 1);

        graphics.fillStyle(COLORS.panelGlass, 0.55);
        graphics.fillRoundedRect(1, 1, width - 2, 74, 5);
        graphics.fillStyle(COLORS.panel, 0.25);
        graphics.fillRoundedRect(1, 58, width - 2, 22, 3);

        graphics.lineStyle(1, COLORS.lineSoft, 0.9);
        graphics.lineBetween(
            CONTENT_X,
            height - 34,
            CONTENT_RIGHT,
            height - 34
        );
        graphics.lineStyle(1, COLORS.brass, 0.28);
        graphics.lineBetween(CONTENT_X, height - 33, CONTENT_X + 24, height - 33);
    }
}

function factionTextColor(controller: FactionId | null): string {
    if (controller === 'player') {
        return TEXT.verdigris;
    }

    if (controller === 'eastern') {
        return TEXT.danger;
    }

    return TEXT.muted;
}

function regionalTraitLabel(trait: RegionalTrait): string {
    return trait.split('-').map(word =>
        word.charAt(0).toUpperCase() + word.slice(1)
    ).join(' ');
}

function regionalTraitColor(trait: RegionalTrait): number {
    if (trait === 'woodland' || trait === 'lush') return COLORS.verdigris;
    if (trait === 'mountain-country' || trait === 'highlands' ||
        trait === 'rugged' || trait === 'pass-country') return COLORS.brass;
    if (trait === 'riverlands' || trait === 'coastlands' ||
        trait === 'cool' || trait === 'island') return COLORS.sage;
    if (trait === 'warm') return COLORS.terracotta;
    return COLORS.ochre;
}

function recruitmentReasonText(recruitment: HudRecruitmentState): string {
    switch (recruitment.reason) {
        case 'settlement-not-found':
            return 'No settlement here. Move the army onto a player-held ' +
                'settlement to recruit.';
        case 'settlement-not-player-controlled':
            return recruitment.controller === 'eastern'
                ? 'This settlement is held by the Eastern faction.'
                : 'This settlement is neutral. Claim it before recruiting.';
        case 'army-not-present':
            return 'The army must be stationed on the settlement hex.';
        case 'army-animating':
            return 'The army must finish moving before it can recruit.';
        case 'pending-movement':
            return 'Cancel the army’s movement order before recruiting.';
        default:
            return 'Recruitment is unavailable.';
    }
}
