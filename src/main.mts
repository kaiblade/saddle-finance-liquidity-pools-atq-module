import fetch from "node-fetch";
import { ContractTag, ITagService } from "atq-types";

const SUBGRAPH_URLS: Record<string, { decentralized: string }> = {
  // All endpoints below correspond to saddle finance's subgraphs by subgraphs.messari.eth (0x7e8f317a45d67e27e095436d2e0d47171e7c769f)  
  
  // Optimism
  "10": {
    decentralized:
      "https://gateway-arbitrum.network.thegraph.com/api/[api-key]/deployments/id/QmWiHNqPxTuGLTV4gJcKyQeHfuN3DV8GeJPrwRfdujo1J3",
  },
  // Arbitrum One
  "42161": {
    decentralized:
      "https://gateway-arbitrum.network.thegraph.com/api/[api-key]/deployments/id/QmPpNXZS6SfP7LYFgV1aHRwqSGrZRHB3piFMtz6qKsVH7o",
  },
};

const PROTOCOL_NETWORKS: Record<string, { network: string }> = {
  "10": {
    network:
      "Optimism",
  },
  "42161": {
    network:
      "Arbitrum One",
  },
};


interface LiquidityPool {
  id: string;
  name: string;
  symbol: string;
}

interface GraphQLData {
  liquidityPools: LiquidityPool[];
}

interface GraphQLResponse {
  data?: GraphQLData;
  errors?: { message: string }[];
}

// defining headers for query
const headers: Record<string, string> = {
  "Content-Type": "application/json",
  Accept: "application/json",
};

const GET_LIQUIDITYPOOLS_QUERY = `
  query GetLiquidityPools($lastId: Bytes!) {
    liquidityPools(
      first: 1000,
      orderBy: id,
      orderDirection: asc,
      where: { id_gt: $lastId }
    ) {
      id
      name
      symbol
    }
  }
`;

function isError(e: unknown): e is Error {
  return (
    typeof e === "object" &&
    e !== null &&
    "message" in e &&
    typeof (e as Error).message === "string"
  );
}

const camelCaseToSpaced = (input: string): string => {
  // This regular expression finds all occurrences where a lowercase letter or a number is directly followed by an uppercase letter and inserts a space between them.
  return input.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
};

async function fetchData(
  subgraphUrl: string,
  lastId: string
): Promise<LiquidityPool[]> {
  const response = await fetch(subgraphUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: GET_LIQUIDITYPOOLS_QUERY,
      variables: { lastId },
    }),
  });

  if (!response.ok) {
    throw new Error(`HTTP error: ${response.status}`);
  }

  const result = (await response.json()) as GraphQLResponse;
  if (result.errors) {
    console.error(`GraphQL query failed with ${result.errors.length} error(s)`);
    throw new Error(
      "GraphQL query failed - check network connectivity and API key"
    );
  }
  if (!result.data || !result.data.liquidityPools) {
    throw new Error("No liquidityPools data found.");
  }
  return result.data.liquidityPools;
}

function prepareUrl(chainId: string, apiKey: string): string {
  const urls = SUBGRAPH_URLS[chainId];
  if (!urls || isNaN(Number(chainId))) {
    const supportedChainIds = Object.keys(SUBGRAPH_URLS).join(", ");

    throw new Error(
      `Unsupported or invalid Chain ID provided: ${chainId}. Only the following values are accepted: ${supportedChainIds}`
    );
  }
  return urls.decentralized.replace("[api-key]", encodeURIComponent(apiKey));
}

function truncateString(text: string, maxLength: number) {
  if (text.length > maxLength) {
    return text.substring(0, maxLength - 3) + "..."; // Subtract 3 for the ellipsis
  }
  return text;
}

function containsHtmlOrMarkdown(text: string): boolean {
  // Enhanced security validation
  const patterns = [
    /<[^>]+>/, // HTML tags
    /javascript:/i, // JavaScript protocol
    /data:/i, // Data protocol
    /vbscript:/i, // VBScript protocol
    /on\w+\s*=/i, // Event handlers (onclick, onload, etc.)
    /<script/i, // Script tags
    /&\w+;/, // HTML entities
    /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/, // Control characters
  ];

  return patterns.some((pattern) => pattern.test(text));
}

function isValidAddress(address: string): boolean {
  // Ethereum address validation: 42 chars, starts with 0x, hex only
  return /^0x[a-fA-F0-9]{40}$/.test(address);
}

// Local helper function used by returnTags
function transformLiquidityPoolsToTags(
  chainId: string,
  liquidityPools: LiquidityPool[]
): ContractTag[] {
  const validLiquidityPools: LiquidityPool[] = [];

  liquidityPools.forEach((liquidityPool) => {
    const liquidityPoolNameInvalid =
      containsHtmlOrMarkdown(liquidityPool.name) || !liquidityPool.name;

    const liquidityPoolSymbolInvalid =
      containsHtmlOrMarkdown(liquidityPool.symbol) || !liquidityPool.symbol;

    const addressInvalid = !isValidAddress(liquidityPool.id);
    
    

    if (
      liquidityPoolNameInvalid ||
      liquidityPoolSymbolInvalid ||
      addressInvalid
    ) {
      console.log(
        `liquidityPool rejected due to invalid content. liquidityPool ID: ${liquidityPool.id?.substring(
          0,
          10
        )}...`
      );
    } else {
      validLiquidityPools.push(liquidityPool);
    }
  });

  return validLiquidityPools.map((liquidityPool) => {
    // Public Name Tag must be at most 50 characters; we reserve 5 chars for " Pool" 
    
    const maxliquidityPoolNameLength = 45;
    const truncatedLiquidityPoolName = truncateString(liquidityPool.name, maxliquidityPoolNameLength);
  
    return {
      "Contract Address": `eip155:${chainId}:${liquidityPool.id}`,
      "Public Name Tag": `${truncatedLiquidityPoolName} Pool`,
      "Project Name": "Saddle Finance",
      "UI/Website Link": "https://docs.saddle.finance/",
      "Public Note":  `Saddle Finance's ${liquidityPool.name} (symbol: ${liquidityPool.symbol}) liquidity pool on ${PROTOCOL_NETWORKS[chainId].network} network`
    };

  });
  
}

// The main logic for this module
class TagService implements ITagService {
  // Using an arrow function for returnTags
  returnTags = async (
    chainId: string,
    apiKey: string
  ): Promise<ContractTag[]> => {
    // For Bytes-based IDs we must start with a valid minimal value (zero address)
    let lastId: string = "0x0000000000000000000000000000000000000000";
    let allTags: ContractTag[] = [];
    let isMore = true;

    const url = prepareUrl(chainId, apiKey);

    while (isMore) {
      try {
        const liquidityPools = await fetchData(url, lastId);
        allTags.push(...transformLiquidityPoolsToTags(chainId, liquidityPools));

        isMore = liquidityPools.length === 1000;
        if (isMore) {
          lastId = liquidityPools[liquidityPools.length - 1].id;
        }
      } catch (error) {
        if (isError(error)) {
          console.error(`An error occurred: ${error.message}`);
          throw new Error(`Failed fetching data: ${error}`); // Propagate a new error with more context
        } else {
          console.error("An unknown error occurred.");
          throw new Error(
            "An unknown error occurred during fetch operation."
          ); // Throw with a generic error message if the error type is unknown
        }
      }
    }
    return allTags;
  };
}

// Creating an instance of TagService
const tagService = new TagService();

// Exporting the returnTags method directly
export const returnTags = tagService.returnTags;
