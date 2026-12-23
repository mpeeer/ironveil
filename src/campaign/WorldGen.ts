import campaignData from '../../content/campaign.json';
import convoysData from '../../content/convoys.json';
import contractsData from '../../content/contracts.json';
import factionsData from '../../content/factions.json';
import resourcesData from '../../content/resources.json';
import sectorsData from '../../content/sectors.json';
import sitesData from '../../content/sites.json';
import type {
  FactionId,
  IntelMap,
  ResourceKind,
  ResourceStock,
  SectorBounds,
  SectorId,
  SectorState,
} from '../types';
import { createSectorState } from './SectorState';
import type { IntelConfig } from '../intel/IntelSystem';
import type { DirectorConfig } from './CampaignDirector';
import type { LoyaltyConfig } from './Loyalty';
import type { ContractBoardConfig, ContractDef } from './ContractBoard';

/**
 * Deterministic world model generated from the content files and a seed.
 * Pure data: no Three.js, Rapier or DOM. The existing valley geometry is the
 * rendered surface; sectors partition it for control, intel and streaming.
 */

export interface FactionDef {
  id: FactionId;
  name: string;
  playable: boolean;
  color: string;
}

export interface ResourceDef {
  id: ResourceKind;
  name: string;
  unit: string;
  lossRate: number;
}

export interface SectorSiteRef {
  id: string;
  kind: string;
  name: string;
  pos: [number, number];
  nodeId?: string;
}

export interface SectorDef {
  id: SectorId;
  region: string;
  name: string;
  grid: [number, number];
  biome: string;
  bounds: SectorBounds;
  center: [number, number];
  coverDensity: number;
  roads: string[];
  sites: string[];
  initial: Partial<SectorState>;
}

export interface SupplyNodeDef {
  id: string;
  kind: 'source' | 'depot' | 'fob' | 'cache' | 'town';
  name: string;
  sector: SectorId;
  owner: FactionId;
  pos: [number, number];
  capacity: ResourceStock;
  stock: ResourceStock;
  productionPerHour: ResourceStock;
  consumptionPerHour: ResourceStock;
  routes: string[];
  operational: boolean;
  captureValue: number;
}

export interface FobModuleDef {
  id: string;
  name: string;
  cost: Partial<ResourceStock>;
  buildSec: number;
  effect: string;
}

export interface FobConfig {
  siteId: string;
  node: SupplyNodeDef;
  siteRadiusM: number;
  upkeepPerHourPerModule: Partial<ResourceStock>;
  repairCost: Partial<ResourceStock>;
  repairSec: number;
  raidDamage: number;
  offlineHealth: number;
}

export interface CampaignConfig {
  worldSeed: number;
  campaignDaySeconds: number;
  tierRadii: { live: number; warm: number };
  tickRates: { sectorHz: number; factionHz: number; supplyHz: number };
  autosaveSec: number;
  intel: Omit<IntelConfig, 'secondsPerHour'>;
  director: DirectorConfig;
  save: { version: number; maxBytes: number };
}

export interface ConvoyRouteDef {
  id: string;
  name: string;
  points: Array<[number, number]>;
  blocked: boolean;
  threat: Record<string, number>;
}

export interface ConvoyTemplateDef {
  id: string;
  label: string;
  owner: FactionId;
  origin: string;
  destination: string;
  routeId: string;
  manifest: Partial<ResourceStock>;
  escort: { soldiers: number; vehicles: string[] };
  intervalHours: number;
  initialDelayHours: number;
  enabled: boolean;
  /** Alternate route used when the main route is too dangerous (M5 slice step 5). */
  alternateRouteId?: string;
  /** Hardened dispatch rule: smaller cargo, heavier escort after route threat rises. */
  hardened?: {
    routeThreatThreshold: number;
    cargoMult: number;
    escortSoldiersAdd: number;
    escortVehicles?: string[];
    labelSuffix?: string;
  };
}

export interface ConvoyContent {
  routes: ConvoyRouteDef[];
  defaults: {
    speedMps: number;
    liveRadiusM: number;
    maxActiveConvoys: number;
    trailSpacingM: number;
  };
  templates: ConvoyTemplateDef[];
}

export interface WorldModel {
  seed: number;
  campaign: CampaignConfig;
  factions: FactionDef[];
  resources: ResourceDef[];
  sectors: SectorDef[];
  sites: SectorSiteRef[];
  nodes: SupplyNodeDef[];
  fobModules: FobModuleDef[];
  fob: FobConfig;
  convoys: ConvoyContent;
  loyalty: LoyaltyConfig;
  contracts: { board: ContractBoardConfig; templates: ContractDef[] };
}

const EMPTY_STOCK: ResourceStock = { fuel: 0, ammo: 0, meds: 0, parts: 0, replacements: 0 };

function stockFrom(partial: Partial<ResourceStock> | undefined): ResourceStock {
  return { ...EMPTY_STOCK, ...(partial ?? {}) };
}

function sectorInitialFrom(raw: Partial<SectorState> & { intel?: Partial<IntelMap> }): Partial<SectorState> {
  const initial: Partial<SectorState> = {};
  if (raw.control) initial.control = raw.control;
  if (typeof raw.controlStrength === 'number') initial.controlStrength = raw.controlStrength;
  if (typeof raw.loyalty === 'number') initial.loyalty = raw.loyalty;
  if (typeof raw.unrest === 'number') initial.unrest = raw.unrest;
  if (typeof raw.alert === 'number') initial.alert = raw.alert;
  if (raw.intel) {
    initial.intel = {
      halcyon: raw.intel.halcyon ?? 0,
      cinder: raw.intel.cinder ?? 0,
      saltworks: raw.intel.saltworks ?? 0,
      neutral: raw.intel.neutral ?? 0,
    };
  }
  if (raw.garrison) initial.garrison = { ...raw.garrison };
  return initial;
}

/** Builds the slice world from content JSON. The seed is stored in the model. */
export function generateWorld(seedOverride?: number): WorldModel {
  const campaign = campaignData as unknown as CampaignConfig;
  const sectorsRaw = sectorsData as unknown as {
    loyalty?: Partial<LoyaltyConfig>;
    sectors: Array<(typeof sectorsData.sectors)[number]>;
  };
  const loyalty: LoyaltyConfig = {
    collateralPenalty: 8,
    convoyAmbushBonus: 3,
    defenceBonus: 5,
    contractCompleteBonus: 4,
    contractFailPenalty: 6,
    min: 0,
    max: 100,
    ...(sectorsRaw.loyalty ?? {}),
  };
  const seed = seedOverride ?? campaign.worldSeed;

  const sectors: SectorDef[] = sectorsRaw.sectors.map((raw) => ({
    id: raw.id,
    region: raw.region,
    name: raw.name,
    grid: [raw.grid[0], raw.grid[1]],
    biome: raw.biome,
    bounds: { ...raw.bounds },
    center: [raw.center[0], raw.center[1]],
    coverDensity: raw.coverDensity,
    roads: [...raw.roads],
    sites: [...raw.sites],
    initial: sectorInitialFrom(raw.initial as Partial<SectorState> & { intel?: Partial<IntelMap> }),
  }));

  const nodes: SupplyNodeDef[] = sitesData.nodes.map((raw) => ({
    id: raw.id,
    kind: raw.kind as SupplyNodeDef['kind'],
    name: raw.name,
    sector: raw.sector,
    owner: raw.owner as FactionId,
    pos: [raw.pos[0], raw.pos[1]],
    capacity: stockFrom(raw.capacity),
    stock: stockFrom(raw.stock),
    productionPerHour: stockFrom(raw.productionPerHour),
    consumptionPerHour: stockFrom(raw.consumptionPerHour),
    routes: [...raw.routes],
    operational: raw.operational,
    captureValue: raw.captureValue,
  }));

  const sites: SectorSiteRef[] = sitesData.sites.map((raw) => ({
    id: raw.id,
    kind: raw.kind,
    name: raw.name,
    pos: [raw.pos[0], raw.pos[1]],
    nodeId: raw.nodeId,
  }));

  const fobRaw = sitesData.fob as unknown as {
    siteId: string;
    siteRadiusM: number;
    node: {
      id: string;
      kind: string;
      name: string;
      sector: string;
      owner: string;
      pos: [number, number];
      capacity: Partial<ResourceStock>;
      stock: Partial<ResourceStock>;
      productionPerHour: Partial<ResourceStock>;
      consumptionPerHour: Partial<ResourceStock>;
      routes: string[];
      operational: boolean;
      captureValue: number;
    };
    upkeepPerHourPerModule: Partial<ResourceStock>;
    repairCost: Partial<ResourceStock>;
    repairSec: number;
    raidDamage: number;
    offlineHealth: number;
  };
  const fob: FobConfig = {
    siteId: fobRaw.siteId,
    node: {
      id: fobRaw.node.id,
      kind: 'fob',
      name: fobRaw.node.name,
      sector: fobRaw.node.sector,
      owner: fobRaw.node.owner as FactionId,
      pos: [fobRaw.node.pos[0], fobRaw.node.pos[1]],
      capacity: stockFrom(fobRaw.node.capacity),
      stock: stockFrom(fobRaw.node.stock),
      productionPerHour: stockFrom(fobRaw.node.productionPerHour),
      consumptionPerHour: stockFrom(fobRaw.node.consumptionPerHour),
      routes: [...fobRaw.node.routes],
      operational: fobRaw.node.operational,
      captureValue: fobRaw.node.captureValue,
    },
    siteRadiusM: fobRaw.siteRadiusM,
    upkeepPerHourPerModule: { ...fobRaw.upkeepPerHourPerModule },
    repairCost: { ...fobRaw.repairCost },
    repairSec: fobRaw.repairSec,
    raidDamage: fobRaw.raidDamage,
    offlineHealth: fobRaw.offlineHealth,
  };

  return {
    seed,
    campaign,
    factions: factionsData.factions as FactionDef[],
    resources: resourcesData.resources as ResourceDef[],
    sectors,
    sites,
    nodes,
    fobModules: sitesData.fobModules.map((raw) => ({
      id: raw.id,
      name: raw.name,
      cost: { ...raw.cost },
      buildSec: raw.buildSec,
      effect: raw.effect,
    })),
    fob,
    convoys: {
      routes: convoysData.routes.map((raw) => ({
        id: raw.id,
        name: raw.name,
        points: raw.points.map(([x, z]) => [x, z] as [number, number]),
        blocked: raw.blocked,
        threat: { ...raw.threat },
      })),
      defaults: { ...convoysData.defaults },
      templates: convoysData.templates.map((raw) => {
        const extra = raw as unknown as { alternateRouteId?: string; hardened?: ConvoyTemplateDef['hardened'] };
        return {
          id: raw.id,
          label: raw.label,
          owner: raw.owner as FactionId,
          origin: raw.origin,
          destination: raw.destination,
          routeId: raw.routeId,
          manifest: { ...raw.manifest },
          escort: { soldiers: raw.escort.soldiers, vehicles: [...raw.escort.vehicles] },
          intervalHours: raw.intervalHours,
          initialDelayHours: raw.initialDelayHours,
          enabled: raw.enabled,
          alternateRouteId: extra.alternateRouteId,
          hardened: extra.hardened
            ? {
                ...extra.hardened,
                escortVehicles: extra.hardened.escortVehicles ? [...extra.hardened.escortVehicles] : undefined,
              }
            : undefined,
        };
      }),
    },
    loyalty,
    contracts: {
      board: { ...(contractsData.board as ContractBoardConfig) },
      templates: (contractsData.templates as unknown as ContractDef[]).map((def) => ({
        ...def,
        target: { ...def.target },
        requirements: { ...def.requirements },
        winCondition: def.winCondition ? { ...def.winCondition } : undefined,
        windowHours: [def.windowHours[0], def.windowHours[1]],
        rewards: {
          supply: def.rewards.supply ? { ...def.rewards.supply } : undefined,
          standing: def.rewards.standing ? { ...def.rewards.standing } : undefined,
          loyalty: def.rewards.loyalty ? def.rewards.loyalty.map((entry) => ({ ...entry })) : undefined,
        },
        consequences: {
          complete: def.consequences.complete.map((effect) => ({ ...effect })),
          fail: def.consequences.fail.map((effect) => ({ ...effect })),
        },
      })),
    },
  };
}

/** Fresh baseline sector states keyed by sector id. */
export function initialSectorStates(world: WorldModel): Record<SectorId, SectorState> {
  const states: Record<SectorId, SectorState> = {};
  for (const sector of world.sectors) {
    states[sector.id] = createSectorState(sector.initial);
  }
  return states;
}
