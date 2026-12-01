const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { artifacts, ethers, network } = require('hardhat');

async function main() {
    if (network.name !== 'sepolia' || !process.env.SEPOLIA_DEPLOYER_KEY) {
        throw new Error('Select Sepolia and set SEPOLIA_DEPLOYER_KEY.');
    }
    const { chainId } = await ethers.provider.getNetwork();
    if (chainId !== 11155111n) throw new Error('The RPC must be on Sepolia.');

    const registrar = ethers.getAddress(process.env.CHARTER_REGISTRAR || '');
    if (registrar === ethers.ZeroAddress) throw new Error('Set CHARTER_REGISTRAR to a nonzero address.');
    const registryArtifact = await artifacts.readArtifact('CharterBattle');
    const encounterArtifact = await artifacts.readArtifact('CharterBattleEncounter');
    const registry = await ethers.deployContract('CharterBattle', [registrar]);
    const transaction = registry.deploymentTransaction();
    const address = await registry.getAddress();
    console.log(`Broadcast ${transaction.hash} for CharterBattle at ${address}`);
    const receipt = await transaction.wait(2);
    const runtimeCode = await ethers.provider.getCode(address);
    if (runtimeCode === '0x' || await registry.registrar() !== registrar) {
        throw new Error('Deployment verification failed.');
    }

    const deployment = {
        chainId: Number(chainId), address, transactionHash: transaction.hash,
        blockNumber: receipt.blockNumber, blockHash: receipt.blockHash,
        runtimeCodeHash: ethers.keccak256(runtimeCode),
        constructorArguments: [registrar], rulesVersion: Number(await registry.RULES_VERSION()),
        solcVersion: require('solc').version(), evmVersion: 'cancun',
        fhevmSolidityVersion: require('@fhevm/solidity/package.json').version,
        abi: { registry: registryArtifact.abi, encounter: encounterArtifact.abi }
    };
    const directory = path.join(__dirname, '..', 'deployments');
    const file = path.join(directory, `sepolia-${address}.json`);
    await mkdir(directory, { recursive: true });
    await writeFile(file, `${JSON.stringify(deployment, null, 2)}\n`, { flag: 'wx' });
    console.log(`Deployment manifest written to ${file}`);
}

main().catch(error => {
    console.error(error.shortMessage || error.message);
    process.exitCode = 1;
});
