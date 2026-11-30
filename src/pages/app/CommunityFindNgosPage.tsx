import NGODiscoveryPage from './NGODiscoveryPage';

/**
 * Community Member Portal — Find Nearby NGOs
 * Embeds ShareBite's real-time location-based NGO Discovery & Integrated Map experience
 * inside the Community AppShell with direct Request Food Support and NGO chat actions.
 */
export default function CommunityFindNgosPage() {
  return <NGODiscoveryPage embeddedInShell={true} portalMode="community" />;
}
