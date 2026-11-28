const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [authority, authorizedAdmin, attacker] = await hre.ethers.getSigners();

  console.log("Deploying ZeroTrustAccessControl...");
  const contract = await hre.ethers.deployContract("ZeroTrustAccessControl");
  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();

  console.log("Contract deployed at:", contractAddress);

  const deviceId = "CAM-01";
  const tx = await contract.grantAccess(deviceId, authorizedAdmin.address);
  await tx.wait();

  const adminCheck = await contract.isAuthorized(deviceId, authorizedAdmin.address);
  const attackerCheck = await contract.isAuthorized(deviceId, attacker.address);

  console.log("--------------------------------------------------");
  console.log("Camera ID:               ", deviceId);
  console.log("Security Authority:      ", authority.address);
  console.log("Authorized Admin Wallet: ", authorizedAdmin.address);
  console.log("Simulated Hacker Wallet: ", attacker.address);
  console.log("Is Admin Authorized?:    ", adminCheck);
  console.log("Is Hacker Authorized?:   ", attackerCheck);
  console.log("--------------------------------------------------");

  const artifact = await hre.artifacts.readArtifact("ZeroTrustAccessControl");
  const deploymentInfo = {
    rpcUrl: "http://127.0.0.1:8545",
    contractAddress,
    deviceId,
    authorityAddress: authority.address,
    authorizedAdminAddress: authorizedAdmin.address,
    attackerAddress: attacker.address,
    abi: artifact.abi,
  };

  fs.writeFileSync(
    path.join(__dirname, "..", "deployment.json"),
    JSON.stringify(deploymentInfo, null, 2)
  );
  console.log("Saved deployment details to blockchain/deployment.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
