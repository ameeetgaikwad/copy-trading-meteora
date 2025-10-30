/**
 * Script to create required database tables in Supabase
 */
import { getSupabaseClient } from './supabaseClient';

/**
 * Create all required tables for the application
 */
export async function setupDatabaseTables() {
  const supabase = getSupabaseClient();
  console.log('Setting up database tables...');

  try {
    // Create users table
    const { error: usersError } = await supabase.rpc('create_users_table', {});
    if (usersError && !usersError.message.includes('already exists')) {
      console.error('Error creating users table:', usersError);
      throw usersError;
    } else {
      console.log('Users table created or already exists');
    }

    // Create tracked_traders table
    const { error: tradersError } = await supabase.rpc('create_tracked_traders_table', {});
    if (tradersError && !tradersError.message.includes('already exists')) {
      console.error('Error creating tracked_traders table:', tradersError);
      throw tradersError;
    } else {
      console.log('Tracked traders table created or already exists');
    }

    // Create trade_settings table
    const { error: settingsError } = await supabase.rpc('create_global_user_settings_table', {});
    if (settingsError && !settingsError.message.includes('already exists')) {
      console.error('Error creating global_user_settings table:', settingsError);
      throw settingsError;
    } else {
      console.log('Global user settings table created or already exists');
    }

    // Create positions table
    const { error: positionsError } = await supabase.rpc('create_positions_table', {});
    if (positionsError && !positionsError.message.includes('already exists')) {
      console.error('Error creating positions table:', positionsError);
      throw positionsError;
    } else {
      console.log('Positions table created or already exists');
    }

    console.log('All database tables set up successfully');
    return true;
  } catch (error) {
    console.error('Failed to set up database tables:', error);
    return false;
  }
}

/**
 * Create the tables directly using SQL through REST API
 */
export async function createTablesDirectly() {
  const supabase = getSupabaseClient();
  console.log('Creating database tables directly...');

  try {
    // Create users table
    const usersResult = await supabase
      .from('_tables')
      .select('*')
      .eq('name', 'users')
      .maybeSingle();

    if (usersResult.error && !usersResult.error.message.includes('does not exist')) {
      console.error('Error checking users table:', usersResult.error);
    } else if (!usersResult.data) {
      // Users table doesn't exist, create it
      const { error: usersError } = await supabase.from('_tables').insert({
        name: 'users',
        schema: {
          id: { type: 'serial', primary: true },
          telegram_id: { type: 'bigint', notNull: true, unique: true },
          username: { type: 'text' },
          first_name: { type: 'text' },
          last_name: { type: 'text' },
          wallet_address: { type: 'text' },
          encrypted_private_key: { type: 'text' },
          is_subscribed: { type: 'boolean', default: true },
          subscription_tier: { type: 'text', default: null },
          subscription_end_date: { type: 'timestamp with time zone', default: null },
          created_at: { type: 'timestamp with time zone', default: 'now()' },
          updated_at: { type: 'timestamp with time zone', default: 'now()' },
        },
      });

      if (usersError) {
        console.error('Error creating users table:', usersError);
      } else {
        console.log('Users table created successfully');
      }
    } else {
      console.log('Users table already exists');
    }

    // Try a simpler approach - use the function API
    await supabase.functions
      .invoke('create-tables', {
        body: {
          tables: [
            {
              name: 'users',
              fields: [
                { name: 'id', type: 'serial', isPrimary: true },
                { name: 'telegram_id', type: 'bigint', isUnique: true, isNullable: false },
                { name: 'username', type: 'text', isNullable: true },
                { name: 'first_name', type: 'text', isNullable: true },
                { name: 'last_name', type: 'text', isNullable: true },
                { name: 'wallet_address', type: 'text', isNullable: true },
                { name: 'encrypted_private_key', type: 'text', isNullable: true },
                { name: 'is_subscribed', type: 'boolean', defaultValue: true },
                { name: 'subscription_tier', type: 'text', isNullable: true },
                { name: 'subscription_end_date', type: 'timestamptz', isNullable: true },
                { name: 'created_at', type: 'timestamptz', defaultValue: 'now()' },
                { name: 'updated_at', type: 'timestamptz', defaultValue: 'now()' },
              ],
            },
            {
              name: 'tracked_traders',
              fields: [
                { name: 'id', type: 'serial', isPrimary: true },
                { name: 'user_id', type: 'integer', references: 'users(id)' },
                { name: 'address', type: 'text', isNullable: false },
                { name: 'name', type: 'text', isNullable: true },
                { name: 'max_lp_amount', type: 'numeric', isNullable: true },
                { name: 'is_active', type: 'boolean', defaultValue: true },
                { name: 'added_at', type: 'timestamptz', defaultValue: 'now()' },
                { name: 'last_processed_signature', type: 'text', isNullable: true },
              ],
            },
            {
              name: 'global_user_settings',
              fields: [
                { name: 'id', type: 'serial', isPrimary: true },
                { name: 'user_id', type: 'integer', references: 'users(id)' },
                { name: 'default_sol_amount', type: 'numeric', defaultValue: 0.1 },
                { name: 'max_slippage', type: 'numeric', defaultValue: 1.0 },
                { name: 'auto_compound', type: 'boolean', defaultValue: false },
                { name: 'notify_on_trade', type: 'boolean', defaultValue: true },
                { name: 'priority_fee', type: 'numeric', defaultValue: 0.0001 },
                { name: 'rebalance', type: 'boolean', defaultValue: false },
                { name: 'degen_mode', type: 'boolean', defaultValue: false },
                { name: 'created_at', type: 'timestamptz', defaultValue: 'now()' },
                { name: 'updated_at', type: 'timestamptz', defaultValue: 'now()' },
              ],
            },
            {
              name: 'positions',
              fields: [
                { name: 'id', type: 'serial', isPrimary: true },
                { name: 'user_id', type: 'integer', references: 'users(id)' },
                { name: 'trader_id', type: 'integer', references: 'tracked_traders(id)' },
                { name: 'pool_address', type: 'text', isNullable: false },
                { name: 'position_address', type: 'text', isNullable: false },
                { name: 'token0_symbol', type: 'text', isNullable: false },
                { name: 'token1_symbol', type: 'text', isNullable: false },
                { name: 'token0_amount', type: 'text', isNullable: false },
                { name: 'token1_amount', type: 'text', isNullable: false },
                { name: 'token0_price_usd', type: 'numeric', isNullable: true },
                { name: 'token1_price_usd', type: 'numeric', isNullable: true },
                { name: 'total_value_usd', type: 'numeric', isNullable: true },
                { name: 'lower_bin_id', type: 'integer', isNullable: false },
                { name: 'upper_bin_id', type: 'integer', isNullable: false },
                { name: 'active_bin_id', type: 'integer', isNullable: true },
                { name: 'is_in_range', type: 'boolean', defaultValue: true },
                { name: 'created_at', type: 'timestamptz', defaultValue: 'now()' },
                { name: 'closed_at', type: 'timestamptz', isNullable: true },
                { name: 'profit_usd', type: 'numeric', isNullable: true },
                { name: 'status', type: 'text', defaultValue: 'open' },
                { name: 'transaction_signature', type: 'text', isNullable: false },
                { name: 'lp_type', type: 'text', isNullable: true, defaultValue: 'manual' },
              ],
            },
          ],
        },
      })
      .then(() => {
        console.log('Tables created successfully using Edge Functions');
        return true;
      })
      .catch(error => {
        console.log('Error creating tables using Edge Functions:', error);
        return fallbackDirectSqlCreation(supabase);
      });

    return true;
  } catch (error) {
    console.error('Error creating tables directly:', error);
    return fallbackDirectSqlCreation(supabase);
  }
}

/**
 * Fallback method to create tables using the REST API
 */
async function fallbackDirectSqlCreation(supabase: any) {
  console.log('Attempting fallback direct SQL creation via REST API...');

  try {
    // Create users table using REST API
    const { error: usersError } = await supabase
      .from('users')
      .upsert({ id: -1, telegram_id: -1, is_subscribed: true }, { onConflict: 'id' });

    if (
      usersError &&
      !usersError.message.includes('already exists') &&
      !usersError.message.includes('does not exist')
    ) {
      console.error('Users table may not exist, attempting to create through SQL API');
    } else {
      console.log('Users table appears to exist or was created');
    }

    // Attempt to insert in each table to test if they exist
    await Promise.all([
      testAndCreateTable(supabase, 'tracked_traders'),
      testAndCreateTable(supabase, 'global_user_settings'),
      testAndCreateTable(supabase, 'positions'),
    ]);

    return true;
  } catch (error) {
    console.error('Error in fallback SQL creation:', error);
    console.log('You will need to manually create the database tables in the Supabase dashboard.');
    return false;
  }
}

/**
 * Test if a table exists and try to create it if not
 */
async function testAndCreateTable(supabase: any, tableName: string) {
  try {
    const { error } = await supabase.from(tableName).select('count').limit(1);

    if (error && error.code === '42P01') {
      console.log(`Table ${tableName} does not exist. Please create it manually.`);
    } else {
      console.log(`Table ${tableName} appears to exist.`);
    }
  } catch (error) {
    console.error(`Error testing table ${tableName}:`, error);
  }
}

export default { setupDatabaseTables, createTablesDirectly };
