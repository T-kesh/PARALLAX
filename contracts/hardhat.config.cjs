require('@nomicfoundation/hardhat-ethers');
require('@nomicfoundation/hardhat-verify');
require('@fhevm/hardhat-plugin');

const { subtask } = require('hardhat/config');
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require('hardhat/builtin-tasks/task-names');

const compiler = '0.8.27';
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async ({ solcVersion }, _hre, runSuper) => {
    if (solcVersion !== compiler) return runSuper();
    return {
        compilerPath: require.resolve('solc/soljson.js'),
        isSolcJs: true,
        version: compiler,
        longVersion: require('solc').version()
    };
});

const { SEPOLIA_RPC_URL, SEPOLIA_DEPLOYER_KEY, ETHERSCAN_API_KEY } = process.env;

module.exports = {
    solidity: {
        version: compiler,
        settings: { evmVersion: 'cancun', optimizer: { enabled: true, runs: 200 } }
    },
    paths: { sources: './src', tests: './specs' },
    networks: {
        hardhat: { chainId: 31337, hardfork: 'cancun' },
        ...(SEPOLIA_RPC_URL && {
            sepolia: {
                chainId: 11155111,
                url: SEPOLIA_RPC_URL,
                accounts: SEPOLIA_DEPLOYER_KEY ? [SEPOLIA_DEPLOYER_KEY] : []
            }
        })
    },
    etherscan: { apiKey: ETHERSCAN_API_KEY || '' },
    mocha: { timeout: 120_000 }
};
