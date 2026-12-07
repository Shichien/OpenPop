import "server-only";

import manifest from "../../runtime/unity-webgl/build-manifest.json";

import { DEFAULT_UNITY_VERSION, UNITY_VERSIONS } from "@/lib/constants";
import { r2PublicUrl } from "@/lib/config";

type CatalogEntry = {
  directory?: string;
  loader?: string;
  compression?: string;
  replayCaptureAvailable?: boolean;
  r2Enabled?: boolean;
  files?: Partial<Record<"dataUrl" | "frameworkUrl" | "codeUrl", string>>;
};

export type PracticeBuild = {
  id: string;
  label: string;
  available: boolean;
  error?: string;
  replayCaptureAvailable?: boolean;
  loaderUrl?: string;
  dataUrl?: string;
  frameworkUrl?: string;
  codeUrl?: string;
  streamingAssetsUrl?: string;
  r2Enabled?: boolean;
  compression?: string;
  companyName?: string;
  productName?: string;
  productVersion?: string;
};


export function practiceBuildManifest(version: (typeof UNITY_VERSIONS)[number]): PracticeBuild {
  const catalog: CatalogEntry = manifest.versions[version.id];
  const directory = catalog.directory || version.directory;
  const result: PracticeBuild = { id: version.id, label: version.id, available: false };
  if (!catalog.loader || !r2PublicUrl) return { ...result, error: `The asset manifest for ${version.id} is incomplete` };
  const catalogFiles = catalog.files ?? {};
  const buildName = catalog.loader.slice(0, -".loader.js".length);
  const candidates = {
    dataUrl: catalogFiles.dataUrl || `${buildName}.data.br`,
    frameworkUrl: catalogFiles.frameworkUrl || `${buildName}.framework.js.br`,
    codeUrl: catalogFiles.codeUrl || `${buildName}.wasm.br`,
  };
  if (!candidates.dataUrl || !candidates.frameworkUrl || !candidates.codeUrl) {
    return { ...result, error: `The large-file manifest for ${version.id} is incomplete` };
  }
  const localRoot = `/unity-practice-builds/${directory}`;
  const r2Enabled = true;
  const largeRoot = r2Enabled ? `${r2PublicUrl}${localRoot}` : localRoot;
  return {
    ...result,
    available: true,
    replayCaptureAvailable: Boolean(catalog.replayCaptureAvailable),
    loaderUrl: `${largeRoot}/Build/${catalog.loader}`,
    dataUrl: `${largeRoot}/Build/${candidates.dataUrl}`,
    frameworkUrl: `${largeRoot}/Build/${candidates.frameworkUrl}`,
    codeUrl: `${largeRoot}/Build/${candidates.codeUrl}`,
    streamingAssetsUrl: `${largeRoot}/StreamingAssets`,
    r2Enabled,
    compression: catalog.compression || "brotli",
    companyName: "Team Cherry",
    productName: "Hollow Knight",
    productVersion: version.id,
  };
}

export function practiceBuildsPayload() {
  return {
    defaultVersion: DEFAULT_UNITY_VERSION,
    initialLoadCount: 1,
    versions: UNITY_VERSIONS.map(practiceBuildManifest),
  };
}

export function healthPayload() {
  const versions = UNITY_VERSIONS.map(practiceBuildManifest);
  return { ok: versions.every((version) => version.available), project: "pop", versions };
}
