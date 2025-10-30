/**
 * Standalone script to set up the Supabase database
 */
import { createTablesDirectly } from './setupTables';
import { initSupabase } from './supabaseClient';

async function setupDatabase() {
  try {
    console.log('Initializing Supabase connection...');
    initSupabase();

    console.log('Creating database tables...');
    await createTablesDirectly();

    console.log('Database setup completed successfully');
  } catch (error) {
    console.error('Error setting up database:', error);
    process.exit(1);
  }
}

// Run the setup if this script is executed directly
if (require.main === module) {
  setupDatabase()
    .then(() => {
      process.exit(0);
    })
    .catch(error => {
      console.error('Setup failed:', error);
      process.exit(1);
    });
}

export default setupDatabase;
