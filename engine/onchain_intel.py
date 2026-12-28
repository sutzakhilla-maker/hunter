"""Public-chain intelligence adapters and safe scan planning.

This module plans and normalizes read-only blockchain explorer/indexer queries.
It never signs, broadcasts, or submits transactions.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode, quote


@dataclass(frozen=True)
class Chain:
    key: str
    label: str
    family: str
    chain_id: int | None
    explorer: str
    api_kind: str
    api_base: str | None = None
    api_key_env: str | None = None


CHAINS: dict[str, Chain] = {
    "ethereum": Chain("ethereum", "Ethereum", "evm", 1, "https://etherscan.io", "etherscan_v2", "https://api.etherscan.io/v2/api", "ETHERSCAN_API_KEY"),
    "base": Chain("base", "Base", "evm", 8453, "https://basescan.org", "etherscan_v2", "https://api.etherscan.io/v2/api", "ETHERSCAN_API_KEY"),
    "arbitrum": Chain("arbitrum", "Arbitrum One", "evm", 42161, "https://arbiscan.io", "etherscan_v2", "https://api.etherscan.io/v2/api", "ETHERSCAN_API_KEY"),
    "optimism": Chain("optimism", "Optimism", "evm", 10, "https://optimistic.etherscan.io", "etherscan_v2", "https://api.etherscan.io/v2/api", "ETHERSCAN_API_KEY"),
    "polygon": Chain("polygon", "Polygon", "evm", 137, "https://polygonscan.com", "etherscan_v2", "https://api.etherscan.io/v2/api", "ETHERSCAN_API_KEY"),
    "bsc": Chain("bsc", "BNB Smart Chain", "evm", 56, "https://bscscan.com", "etherscan_v2", "https://api.etherscan.io/v2/api", "ETHERSCAN_API_KEY"),
    "avalanche": Chain("avalanche", "Avalanche C-Chain", "evm", 43114, "https://snowtrace.io", "etherscan_v2", "https://api.etherscan.io/v2/api", "ETHERSCAN_API_KEY"),
    "solana": Chain("solana", "Solana", "solana", None, "https://solscan.io", "solscan", "https://api-v2.solscan.io/v2.0", "SOLSCAN_API_KEY"),
    "ton": Chain("ton", "TON", "ton", None, "https://tonscan.org", "tonapi", "https://tonapi.io/v2", "TONAPI_KEY"),
    "polygon-zkevm": Chain("polygon-zkevm", "Polygon zkEVM", "evm", 1101, "https://zkevm.polygonscan.com", "blockscout", "https://zkevm.blockscout.com/api/v2"),
    "gnosis": Chain("gnosis", "Gnosis", "evm", 100, "https://gnosisscan.io", "blockscout", "https://gnosis.blockscout.com/api/v2"),
}


SCAN_KINDS = frozenset({
    "transactions", "internal_transactions", "token_transfers", "nft_transfers",
    "contract_source", "contract_abi", "contract_reads", "events", "holders",
    "staking", "balances", "token_metadata", "creation",
})


def resolve_chain(value: str) -> Chain:
    key = value.strip().lower().replace(" ", "-")
    aliases = {"eth": "ethereum", "mainnet": "ethereum", "sol": "solana",
               "bnb": "bsc", "toncoin": "ton", "arb": "arbitrum"}
    key = aliases.get(key, key)
    if key not in CHAINS:
        raise ValueError(f"Unsupported chain: {value}")
    return CHAINS[key]


def explorer_url(chain: Chain, address: str, section: str = "address") -> str:
    if not address or len(address) > 160:
        raise ValueError("Invalid address or contract identifier")
    path = {"address": "address", "tx": "tx", "token": "token", "contract": "address"}[section]
    return f"{chain.explorer}/{path}/{quote(address, safe='')}"


def scan_plan(chain_name: str, address: str, kinds: list[str] | None = None) -> dict[str, Any]:
    """Return a provider-aware, read-only plan; does not make network calls."""
    chain = resolve_chain(chain_name)
    requested = list(dict.fromkeys(kinds or ["transactions", "token_transfers", "contract_source", "events"]))
    unknown = set(requested) - SCAN_KINDS
    if unknown:
        raise ValueError(f"Unsupported scan kinds: {', '.join(sorted(unknown))}")
    if not address or len(address) > 160:
        raise ValueError("Address, account, or contract is required")

    plan: dict[str, Any] = {
        "chain": chain.key, "chain_label": chain.label, "address": address,
        "requested": requested, "read_only": True, "broadcasts_transactions": False,
        "explorer": explorer_url(chain, address),
        "provider": chain.api_kind, "api_base": chain.api_base,
        "api_key_env": chain.api_key_env, "queries": [],
        "limitations": [],
    }
    if chain.api_kind == "etherscan_v2":
        actions = {
            "transactions": ("account", "txlist"),
            "internal_transactions": ("account", "txlistinternal"),
            "token_transfers": ("account", "tokentx"),
            "nft_transfers": ("account", "tokennfttx"),
            "contract_source": ("contract", "getsourcecode"),
            "contract_abi": ("contract", "getabi"),
            "events": ("logs", "getLogs"),
            "balances": ("account", "balance"),
            "creation": ("contract", "getcontractcreation"),
        }
        for kind in requested:
            if kind in actions:
                module, action = actions[kind]
                plan["queries"].append({"kind": kind, "method": "GET", "params": {
                    "chainid": str(chain.chain_id), "module": module, "action": action,
                    "address": address, "startblock": "0", "endblock": "99999999",
                    "sort": "desc",
                }})
            elif kind in {"holders", "staking", "contract_reads", "token_metadata"}:
                plan["limitations"].append(f"{kind} requires contract-specific ABI, token/holder indexer, or protocol adapter.")
    elif chain.api_kind == "solscan":
        paths = {
            "transactions": "/account/transactions",
            "token_transfers": "/account/transfer",
            "balances": "/account/tokens",
            "token_metadata": "/token/meta",
            "contract_source": "/account/detail",
        }
        for kind in requested:
            if kind in paths:
                plan["queries"].append({"kind": kind, "method": "GET",
                                        "url": chain.api_base + paths[kind],
                                        "params": {"address": address, "limit": 100}})
            else:
                plan["limitations"].append(f"{kind} needs Solana RPC, an IDL-aware adapter, or a specialized indexer.")
    elif chain.api_kind == "tonapi":
        paths = {"transactions": "/accounts/{address}/events",
                 "balances": "/accounts/{address}",
                 "token_transfers": "/accounts/{address}/jettons"}
        for kind in requested:
            if kind in paths:
                plan["queries"].append({"kind": kind, "method": "GET",
                    "url": chain.api_base + paths[kind].format(address=quote(address, safe=""))})
            else:
                plan["limitations"].append(f"{kind} requires TON contract ABI/get-method or staking adapter.")
    elif chain.api_kind == "blockscout":
        paths = {"transactions": "/addresses/{address}/transactions",
                 "token_transfers": "/addresses/{address}/token-transfers",
                 "balances": "/addresses/{address}",
                 "contract_source": "/smart-contracts/{address}",
                 "events": "/addresses/{address}/logs"}
        for kind in requested:
            if kind in paths:
                plan["queries"].append({"kind": kind, "method": "GET",
                    "url": chain.api_base + paths[kind].format(address=quote(address, safe=""))})
            else:
                plan["limitations"].append(f"{kind} requires a protocol-specific adapter or additional indexer.")
    return plan


def discovery_queries(subject: str, chain_name: str | None = None) -> list[str]:
    """Search prompts for public labels and protocol-controlled wallet discovery."""
    subject = subject.strip()
    if not subject or len(subject) > 240:
        raise ValueError("A short public name, protocol, or wallet label is required")
    chain_hint = f" {chain_name}" if chain_name else ""
    return [
        f'"{subject}" official wallet addresses{chain_hint}',
        f'"{subject}" treasury multisig contracts{chain_hint}',
        f'"{subject}" protocol contracts deployer staking contracts{chain_hint}',
        f'site:etherscan.io "{subject}" OR site:solscan.io "{subject}"',
        f'"{subject}" labeled addresses explorer',
    ]


def normalize_evm_transaction(row: dict[str, Any]) -> dict[str, Any]:
    """Normalize explorer-style EVM transaction fields without inventing labels."""
    return {
        "hash": row.get("hash") or row.get("transactionHash"),
        "from": row.get("from"),
        "to": row.get("to"),
        "value_wei": row.get("value"),
        "block_number": row.get("blockNumber"),
        "timestamp": row.get("timeStamp") or row.get("timestamp"),
        "status": row.get("txreceipt_status") or row.get("isError"),
        "input": row.get("input"),
        "method_id": (row.get("input") or "")[:10] or None,
        "contract_address": row.get("contractAddress"),
        "source": row.get("_source", "explorer"),
    }


def trace_edges(transactions: list[dict[str, Any]], seed: str) -> dict[str, Any]:
    """Build a bounded observed transfer graph; only direct observed edges are included."""
    nodes: set[str] = {seed}
    edges = []
    for row in transactions:
        src, dst = row.get("from"), row.get("to")
        if not src or not dst:
            continue
        nodes.update((src, dst))
        edges.append({"from": src, "to": dst, "tx": row.get("hash"),
                      "value": row.get("value"), "timestamp": row.get("timestamp")})
    return {"seed": seed, "nodes": sorted(nodes), "edges": edges,
            "inference_warning": "An observed transfer edge does not prove common ownership or identity."}


def provider_fallbacks(chain_name: str) -> list[dict[str, str]]:
    chain = resolve_chain(chain_name)
    fallbacks = [{"name": "official_explorer", "url": chain.explorer, "mode": "browser_read_only"}]
    if chain.family == "evm":
        fallbacks += [
            {"name": "Blockscout", "url": "https://blockscout.com", "mode": "browser_read_only"},
            {"name": "Routescan", "url": "https://routescan.io", "mode": "browser_read_only"},
        ]
    elif chain.family == "solana":
        fallbacks += [{"name": "Solana Explorer", "url": "https://explorer.solana.com", "mode": "browser_read_only"}]
    elif chain.family == "ton":
        fallbacks += [{"name": "TON Explorer", "url": "https://tonscan.org", "mode": "browser_read_only"}]
    fallbacks.append({"name": "Brave_or_Firecrawl", "url": "configured_search_provider", "mode": "public_search_and_crawl"})
    return fallbacks
